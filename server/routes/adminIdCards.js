const express = require('express')
const multer = require('multer')
const { randomBytes, createHash, randomUUID } = require('node:crypto')
const { createClient } = require('@supabase/supabase-js')
const pool = require('../db')
const { requireAdmin } = require('../auth')

const router = express.Router()
const BUCKET_NAME = process.env.SUPABASE_BUCKET_NAME || 'admission-passports'
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter(req, file, callback) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
      return callback(new Error('Use a JPEG, PNG or WebP passport photograph.'))
    }
    callback(null, true)
  },
})

let supabase
function storage() {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SECRET_KEY) {
    throw new Error('Private photo storage is not configured.')
  }
  if (!supabase) {
    supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    })
  }
  return supabase
}

function text(value, max = 180) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}
function expiry(value) {
  const parsed = new Date(value)
  if (!value || Number.isNaN(parsed.getTime())) return null
  return parsed.toISOString().slice(0, 10)
}
function makeToken() {
  return randomBytes(32).toString('base64url')
}
function hashToken(token) {
  return createHash('sha256').update(token).digest('hex')
}
function makeCardNumber(type, sequence) {
  const year = new Date().getFullYear()
  const number = String(sequence).padStart(5, '0')
  return type === 'student' ? `SKY-STU-${year}-${number}` : `SKY-STF-${year}-${number}`
}

router.use(requireAdmin)

router.get('/', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, holder_type, card_number, full_name, programme, level,
              designation, department, valid_until, status, is_demo, issued_at,
              (valid_until < CURRENT_DATE) AS is_expired
       FROM public.id_card_records
       ORDER BY issued_at DESC, id DESC
       LIMIT 500`
    )
    res.json({ cards: result.rows })
  } catch (error) {
    console.error('ID card list error:', error.message)
    res.status(500).json({ message: 'Unable to retrieve ID cards.' })
  }
})

router.get('/eligible-students', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT a.id, a.application_number, a.student_id, a.surname,
              a.first_name, a.other_names, a.selected_course, a.course_option,
              a.course_class_assigned, a.passport_photo_path, a.created_at
       FROM public.admission_applications a
       JOIN public.admission_payments p ON p.id = a.payment_id
       WHERE a.admission_decision = 'approved'
         AND p.status = 'success'
         AND p.is_demo = FALSE
         AND a.passport_photo_path IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM public.id_card_records c WHERE c.application_id = a.id
         )
       ORDER BY a.created_at DESC
       LIMIT 300`
    )
    res.json({ students: result.rows })
  } catch (error) {
    console.error('Eligible student list error:', error.message)
    res.status(500).json({ message: 'Unable to retrieve eligible students.' })
  }
})

router.post('/students', async (req, res) => {
  const applicationId = Number(req.body?.applicationId)
  const validUntil = expiry(req.body?.validUntil)
  const level = text(req.body?.level, 120)
  if (!Number.isSafeInteger(applicationId) || applicationId < 1 || !validUntil) {
    return res.status(400).json({ message: 'Select an approved student and a valid expiry date.' })
  }

  const client = await pool.connect()
  let committed = false
  try {
    await client.query('BEGIN')
    const found = await client.query(
      `SELECT a.id, a.student_id, a.surname, a.first_name, a.other_names,
              a.selected_course, a.course_option, a.passport_photo_path
       FROM public.admission_applications a
       JOIN public.admission_payments p ON p.id = a.payment_id
       WHERE a.id = $1 AND a.admission_decision = 'approved'
         AND p.status = 'success' AND p.is_demo = FALSE
         AND a.passport_photo_path IS NOT NULL
       FOR UPDATE OF a`,
      [applicationId]
    )
    const student = found.rows[0]
    if (!student) {
      await client.query('ROLLBACK')
      return res.status(409).json({ message: 'Only an approved, paid, non-demo student with a passport photograph can receive an official ID.' })
    }
    const duplicate = await client.query(
      'SELECT id FROM public.id_card_records WHERE application_id = $1',
      [applicationId]
    )
    if (duplicate.rows.length) {
      await client.query('ROLLBACK')
      return res.status(409).json({ message: 'An ID card has already been issued for this student.' })
    }
    let studentId = student.student_id
    if (!studentId) {
      const seq = await client.query("SELECT nextval('public.student_id_card_number_seq') AS n")
      studentId = makeCardNumber('student', seq.rows[0].n)
      await client.query(
        'UPDATE public.admission_applications SET student_id = $1, updated_at = NOW() WHERE id = $2',
        [studentId, applicationId]
      )
    }
    const token = makeToken()
    const name = [student.first_name, student.other_names, student.surname].filter(Boolean).join(' ')
    const programme = [student.selected_course, student.course_option].filter(Boolean).join(' - ')
    const created = await client.query(
      `INSERT INTO public.id_card_records
       (holder_type, application_id, card_number, full_name, programme, level,
        photo_storage_path, valid_until, verification_token_hash, created_by)
       VALUES ('student', $1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, holder_type, card_number, full_name, programme, level, valid_until, status, issued_at`,
      [applicationId, studentId, name, programme, level || student.course_class_assigned || 'Not specified',
       student.passport_photo_path, validUntil, hashToken(token), req.admin.id]
    )
    await client.query('COMMIT')
    committed = true
    res.status(201).json({
      message: 'Student ID registered successfully.',
      card: created.rows[0],
      verificationUrl: `${process.env.PUBLIC_SITE_URL || process.env.CLIENT_ORIGIN || ''}/verify-id/${token}`,
    })
  } catch (error) {
    if (!committed) await client.query('ROLLBACK').catch(() => {})
    console.error('Student ID issue error:', error.message)
    res.status(500).json({ message: 'Unable to issue the student ID.' })
  } finally {
    client.release()
  }
})

router.post('/staff', (req, res, next) => {
  upload.single('photo')(req, res, (error) => {
    if (error) return res.status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({
      message: error.code === 'LIMIT_FILE_SIZE' ? 'Photograph must not exceed 5 MB.' : error.message,
    })
    next()
  })
}, async (req, res) => {
  const fullName = text(req.body?.fullName)
  const designation = text(req.body?.designation, 120)
  const department = text(req.body?.department, 120)
  const validUntil = expiry(req.body?.validUntil)
  if (!fullName || !designation || !department || !validUntil || !req.file) {
    return res.status(400).json({ message: 'Complete all staff details and attach a passport photograph.' })
  }
  const image = req.file.buffer
  const isJpeg = image[0] === 0xff && image[1] === 0xd8 && image[2] === 0xff
  const isPng = image.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
  const isWebp = image.toString('ascii', 0, 4) === 'RIFF' && image.toString('ascii', 8, 12) === 'WEBP'
  if (!(isJpeg || isPng || isWebp)) return res.status(400).json({ message: 'The uploaded photograph is not a valid image.' })
  const ext = isJpeg ? 'jpg' : isPng ? 'png' : 'webp'
  const contentType = isJpeg ? 'image/jpeg' : isPng ? 'image/png' : 'image/webp'
  const photoPath = `staff-id-photos/${randomUUID()}.${ext}`
  try {
    const clientStorage = storage()
    const uploaded = await clientStorage.storage.from(BUCKET_NAME).upload(photoPath, image, {
      contentType, cacheControl: '3600', upsert: false,
    })
    if (uploaded.error) throw uploaded.error
    const token = makeToken()
    const seq = await pool.query("SELECT nextval('public.staff_id_card_number_seq') AS n")
    const cardNumber = makeCardNumber('staff', seq.rows[0].n)
    const result = await pool.query(
      `INSERT INTO public.id_card_records
       (holder_type, card_number, full_name, designation, department,
        photo_storage_path, valid_until, verification_token_hash, created_by)
       VALUES ('staff', $1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id, holder_type, card_number, full_name, designation, department, valid_until, status, issued_at`,
      [cardNumber, fullName, designation, department, photoPath, validUntil, hashToken(token), req.admin.id]
    )
    res.status(201).json({
      message: 'Staff ID registered successfully.',
      card: result.rows[0],
      verificationUrl: `${process.env.PUBLIC_SITE_URL || process.env.CLIENT_ORIGIN || ''}/verify-id/${token}`,
    })
  } catch (error) {
    console.error('Staff ID issue error:', error.message)
    await storage().storage.from(BUCKET_NAME).remove([photoPath]).catch(() => {})
    res.status(500).json({ message: 'Unable to register the staff ID.' })
  }
})

router.post('/:id/refresh-verification', async (req, res) => {
  const id = Number(req.params.id)
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ message: 'Invalid ID card reference.' })
  try {
    const token = makeToken()
    const result = await pool.query(
      `UPDATE public.id_card_records
       SET verification_token_hash = $1, updated_at = NOW()
       WHERE id = $2 AND status = 'active'
       RETURNING id, card_number, valid_until`,
      [hashToken(token), id]
    )
    if (!result.rows.length) return res.status(404).json({ message: 'Active ID card not found.' })
    res.json({
      card: result.rows[0],
      verificationUrl: `${process.env.PUBLIC_SITE_URL || process.env.CLIENT_ORIGIN || ''}/verify-id/${token}`,
    })
  } catch (error) {
    console.error('ID card QR refresh error:', error.message)
    res.status(500).json({ message: 'Unable to refresh the verification QR code.' })
  }
})

router.patch('/:id/revoke', async (req, res) => {
  const id = Number(req.params.id)
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ message: 'Invalid ID card reference.' })
  try {
    const result = await pool.query(
      `UPDATE public.id_card_records
       SET status = 'revoked', revoked_at = NOW(), updated_at = NOW()
       WHERE id = $1 AND status = 'active'
       RETURNING id, card_number, status, revoked_at`,
      [id]
    )
    if (!result.rows.length) return res.status(404).json({ message: 'Active ID card not found.' })
    res.json({ message: 'ID card deactivated successfully.', card: result.rows[0] })
  } catch (error) {
    console.error('ID card revocation error:', error.message)
    res.status(500).json({ message: 'Unable to deactivate this ID card.' })
  }
})

router.get('/:id/photo', async (req, res) => {
  const id = Number(req.params.id)
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ message: 'Invalid ID card reference.' })
  try {
    const found = await pool.query('SELECT photo_storage_path FROM public.id_card_records WHERE id = $1', [id])
    if (!found.rows.length) return res.status(404).json({ message: 'ID card not found.' })
    const { data, error } = await storage().storage.from(BUCKET_NAME)
      .createSignedUrl(found.rows[0].photo_storage_path, 300)
    if (error || !data?.signedUrl) throw error || new Error('Unable to sign photo URL.')
    res.json({ photoUrl: data.signedUrl, expiresIn: 300 })
  } catch (error) {
    console.error('ID card photo error:', error.message)
    res.status(500).json({ message: 'Unable to retrieve the ID photograph.' })
  }
})

module.exports = router
