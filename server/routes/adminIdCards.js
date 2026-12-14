const express = require('express')
const multer = require('multer')
const {
  createHash,
  createHmac,
  randomUUID,
} = require('node:crypto')
const fs = require('node:fs/promises')
const path = require('node:path')
const { PDFDocument, StandardFonts, rgb, PDFName } = require('pdf-lib')
const QRCode = require('qrcode')
const sharp = require('sharp')
const { createClient } = require('@supabase/supabase-js')
const pool = require('../db')
const { requireAdmin } = require('../auth')

const router = express.Router()

const courseNames = {
  'flight-dispatch': 'Flight Dispatch',
  'cabin-crew': 'Cabin Crew',
  'aviation-management': 'Aviation Management',
  'helicopter-landing-officers': 'Helicopter Landing Officers',
  'quality-management': 'Quality Management',
  'safety-management-system': 'Safety Management System',
  'radio-telephony': 'Radio Telephony',
  'search-and-rescue': 'Search and Rescue',
  'dangerous-goods': 'Dangerous Goods',
}


const BUCKET_NAME = process.env.SUPABASE_BUCKET_NAME || 'admission-passports'
const DEMO_PHOTO_BUCKET = process.env.ID_CARD_DEMO_PHOTO_BUCKET || 'id-card-demo-photos'
const TEMPLATE_BUCKET = process.env.ID_CARD_TEMPLATE_BUCKET || 'id-card-templates'
const TEMPLATE_DIR = path.join(__dirname, '..', 'id-templates')
const MAX_PHOTO_SIZE = 5 * 1024 * 1024

// Identify the dedicated boss-demo deployment independently from whether
// its demo-only UI flag is enabled. This keeps official issuance fail-closed.
function isBossDemoDeployment() {
  if (process.env.NODE_ENV === 'development') {
    return process.env.ID_CARD_DEMO_MODE === 'true'
  }
  if (process.env.NODE_ENV !== 'production') return false

  try {
    return new URL(process.env.ID_CARD_DEMO_ALLOWED_ORIGIN).origin ===
      'https://skyrouting-aviation-training-school-git-boss-demo-kelly-7c27.vercel.app'
  } catch {
    return false
  }
}

function demoModeEnabled() {
  if (!isBossDemoDeployment() || process.env.ID_CARD_DEMO_MODE !== 'true') {
    return false
  }

  if (process.env.NODE_ENV === 'development') return true

  try {
    const allowedOrigin = new URL(process.env.ID_CARD_DEMO_ALLOWED_ORIGIN).origin
    const publicOrigin = new URL(process.env.PUBLIC_SITE_URL).origin
    return allowedOrigin === publicOrigin &&
      allowedOrigin === 'https://skyrouting-aviation-training-school-git-boss-demo-kelly-7c27.vercel.app'
  } catch {
    return false
  }
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PHOTO_SIZE, files: 1 },
  fileFilter(req, file, callback) {
    if (!['image/jpeg', 'image/png'].includes(file.mimetype)) {
      return callback(new Error('Use a JPEG or PNG passport photograph for ID cards.'))
    }
    callback(null, true)
  },
})

let supabaseClient
function storage() {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SECRET_KEY) {
    throw new Error('Private Supabase storage is not configured.')
  }
  if (!supabaseClient) {
    supabaseClient = createClient(
      process.env.SUPABASE_URL,
      process.env.SUPABASE_SECRET_KEY,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
          detectSessionInUrl: false,
        },
      }
    )
  }
  return supabaseClient
}

function idSecret() {
  const secret = process.env.ID_CARD_QR_SECRET
  if (typeof secret !== 'string' || Buffer.byteLength(secret, 'utf8') < 32) {
    throw new Error('ID_CARD_QR_SECRET must be configured with at least 32 characters.')
  }
  return secret
}

// A versioned HMAC token can be reconstructed for reprinting without saving
// a raw bearer token in the database. Incrementing the version invalidates
// every previously printed QR code for that card.
function makeToken(cardId, version) {
  return createHmac('sha256', idSecret())
    .update(`skyrouting-id-card:${cardId}:${version}`)
    .digest('base64url')
}
function hashToken(token) {
  return createHash('sha256').update(token).digest('hex')
}
function makeCardNumber(type, sequence, isDemo = false) {
  const year = new Date().getFullYear()
  const serial = String(sequence).padStart(5, '0')
  const prefix = isDemo ? 'DEMO-' : ''
  return type === 'student'
    ? `${prefix}SKY-STU-${year}-${serial}`
    : `${prefix}SKY-STF-${year}-${serial}`
}
function text(value, max = 180) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}
function dateOnly(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = new Date(`${value}T00:00:00.000Z`)
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value
    ? null
    : value
}
function isTodayOrFuture(value) {
  return value >= new Date().toISOString().slice(0, 10)
}

function displayDate(value) {
  const day = value instanceof Date
    ? value.toISOString().slice(0, 10)
    : String(value).slice(0, 10)
  const date = new Date(`${day}T00:00:00.000Z`)
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date)
}
function publicSiteUrl() {
  const origin = process.env.PUBLIC_SITE_URL || process.env.CLIENT_ORIGIN
  if (!origin) throw new Error('PUBLIC_SITE_URL must be configured for QR verification.')
  return new URL(origin).origin
}
function identifyPhoto(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpg'
  }
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  )) return 'png'
  return null
}
async function removePhoto(photoPath, bucketName = BUCKET_NAME) {
  if (!photoPath) return
  try {
    const { error } = await storage().storage.from(bucketName).remove([photoPath])
    if (error) console.error('ID photograph cleanup error:', error.message)
  } catch (error) {
    console.error('ID photograph cleanup error:', error.message)
  }
}
async function signedPhotoBytes(photoPath, bucketName = BUCKET_NAME) {
  const { data, error } = await storage().storage.from(bucketName).download(photoPath)
  if (error || !data) throw error || new Error('ID photograph was not found.')
  const bytes = Buffer.from(await data.arrayBuffer())

  // Normalize JPEG, PNG and older WebP admissions photos to an upright PNG
  // before embedding. This also applies EXIF orientation and avoids stretching
  // metadata-rotated photos in the printed ID card.
  try {
    const converted = await sharp(bytes, { limitInputPixels: 25_000_000 })
      .rotate()
      .resize(820, 1000, { fit: 'cover', position: 'centre' })
      .png()
      .toBuffer()
    return { bytes: converted, type: 'png' }
  } catch {
    const unsupported = new Error('This passport photograph could not be converted for ID card printing. Replace it with a clear JPEG or PNG image.')
    unsupported.statusCode = 422
    throw unsupported
  }
}
function fitText(page, value, font, maxWidth, x, y, color) {
  let content = String(value || '').trim()
  let size = 6.5
  while (size > 4.2 && font.widthOfTextAtSize(content, size) > maxWidth) size -= 0.25
  while (font.widthOfTextAtSize(content, size) > maxWidth && content.length > 4) {
    content = `${content.slice(0, -2)}…`
  }
  page.drawText(content, { x, y, size, font, color, maxWidth })
}
function drawField(page, font, rect, value) {
  const [x1, y1, x2] = rect
  fitText(page, value, font, x2 - x1 - 3, x1 + 1.5, y1 + 2.1, rgb(0.055, 0.13, 0.31))
}

async function loadTemplateBytes(templateName) {
  let storageError
  try {
    const { data, error } = await storage().storage.from(TEMPLATE_BUCKET).download(templateName)
    if (!error && data) return Buffer.from(await data.arrayBuffer())
    storageError = error
  } catch (error) {
    storageError = error
  }

  // Local development may use the untracked template PDFs. Production must
  // load these sensitive school designs from a private Supabase bucket.
  if (process.env.NODE_ENV !== 'production') {
    try {
      return await fs.readFile(path.join(TEMPLATE_DIR, templateName))
    } catch {
      // Continue and report the private-storage configuration error below.
    }
  }

  const unavailable = new Error(
    `The approved ID template ${templateName} is unavailable in private Supabase Storage bucket "${TEMPLATE_BUCKET}".`
  )
  unavailable.statusCode = 503
  if (storageError) unavailable.cause = storageError
  throw unavailable
}

async function buildCardPdf(card) {
  const templateName = card.holder_type === 'staff'
    ? 'SkyRouting_Staff_ID.pdf'
    : 'SkyRouting_Student_ID.pdf'
  const templateBytes = await loadTemplateBytes(templateName)

  const pdf = await PDFDocument.load(templateBytes)
  const pages = pdf.getPages()
  if (pages.length !== 2) throw new Error('The ID template must contain exactly two pages.')

  // Remove the original fillable widgets and their JavaScript import-photo
  // action. The approved artwork itself remains untouched.
  for (const page of pages) page.node.delete(PDFName.of('Annots'))
  pdf.catalog.delete(PDFName.of('AcroForm'))

  const front = pages[0]
  const regular = await pdf.embedFont(StandardFonts.Helvetica)
  const qrToken = makeToken(card.id, card.verification_version)
  if (hashToken(qrToken) !== card.verification_token_hash) {
    const error = new Error('The QR secret does not match this ID record. Restore the original ID_CARD_QR_SECRET before printing or renewing cards.')
    error.statusCode = 409
    throw error
  }
  const qrUrl = `${publicSiteUrl()}/verify-id/${qrToken}`
  const [photo, qrBytes] = await Promise.all([
    signedPhotoBytes(card.photo_storage_path, card.is_demo ? DEMO_PHOTO_BUCKET : BUCKET_NAME),
    QRCode.toBuffer(qrUrl, {
      type: 'png',
      width: 320,
      margin: 1,
      errorCorrectionLevel: 'H',
    }),
  ])

  const passport = photo.type === 'jpg'
    ? await pdf.embedJpg(photo.bytes)
    : await pdf.embedPng(photo.bytes)

  // Photo is fitted into the existing blank portrait frame, leaving its
  // printed blue/gold border visible.
  front.drawImage(passport, {
    x: 14.6,
    y: 94.0,
    width: 54.6,
    height: 66.5,
  })

  // Mask the sample QR printed in the blank artwork and place the unique
  // per-card verification QR in the same reserved space.
  front.drawRectangle({
    x: 14.6,
    y: 48.4,
    width: 40.2,
    height: 39.0,
    color: rgb(1, 1, 1),
  })
  const qrImage = await pdf.embedPng(qrBytes)
  front.drawImage(qrImage, {
    x: 16.1,
    y: 49.7,
    width: 36.6,
    height: 36.6,
  })

  if (card.holder_type === 'staff') {
    drawField(front, regular, [106.921, 147.139, 169.7003], card.full_name)
    drawField(front, regular, [113.7875, 129.9728, 169.7003], card.card_number)
    drawField(front, regular, [127.5204, 115.5041, 169.7003], card.designation)
    drawField(front, regular, [126.049, 101.0354, 169.7003], card.department)
    drawField(front, regular, [120.1635, 87.05722, 169.7003], displayDate(card.valid_until))
  } else {
    drawField(front, regular, [107.1662, 148.6104, 169.7003], card.full_name)
    drawField(front, regular, [121.6349, 131.1989, 169.7003], card.card_number)
    drawField(front, regular, [125.8038, 116.2398, 169.7003], card.programme)
    drawField(front, regular, [104.4687, 101.7711, 169.7003], card.level)
    drawField(front, regular, [121.6349, 87.79292, 169.7003], displayDate(card.valid_until))
  }

  // Demo records must remain unmistakably non-official on both sides of the PDF.
  if (card.is_demo) {
    const warningFont = await pdf.embedFont(StandardFonts.HelveticaBold)
    for (const page of pages) {
      const { width } = page.getSize()
      page.drawRectangle({
        x: 0,
        y: 0,
        width,
        height: 15,
        color: rgb(0.72, 0.04, 0.04),
      })
      page.drawText('DEMONSTRATION ONLY - NOT VALID FOR IDENTIFICATION', {
        x: 5,
        y: 4.2,
        size: 6.1,
        font: warningFont,
        color: rgb(1, 1, 1),
      })
    }
  }

  // The approved reverse page, including the school's terms, is preserved.
  pdf.setTitle(`SkyRouting ${card.is_demo ? 'DEMONSTRATION ' : ''}${card.holder_type} ID card - ${card.card_number}`)
  pdf.setAuthor('SkyRouting Aviation Training School Ltd/GTE')
  pdf.setSubject(card.is_demo
    ? 'DEMONSTRATION ONLY - NOT VALID FOR IDENTIFICATION.'
    : 'Official ID card - scan the QR code to verify current validity.')
  pdf.setCreator('SkyRouting Digital ID Management')
  return Buffer.from(await pdf.save({ useObjectStreams: false }))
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
    return res.json({ cards: result.rows })
  } catch (error) {
    console.error('ID card list error:', error.message)
    return res.status(500).json({ message: 'Unable to retrieve ID cards.' })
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
    return res.json({ students: result.rows })
  } catch (error) {
    console.error('Eligible student list error:', error.message)
    return res.status(500).json({ message: 'Unable to retrieve eligible students.' })
  }
})

router.get('/demo/status', (req, res) => {
  return res.json({ enabled: demoModeEnabled() })
})

router.post('/students', async (req, res) => {
  if (isBossDemoDeployment()) {
    return res.status(403).json({ message: 'Official student ID issuance is disabled on the boss demonstration website. Use the Demo Test Card section.' })
  }
  const applicationId = Number(req.body?.applicationId)
  const validUntil = dateOnly(req.body?.validUntil)
  const level = text(req.body?.level, 120)
  if (!Number.isSafeInteger(applicationId) || applicationId < 1 || !validUntil || !isTodayOrFuture(validUntil)) {
    return res.status(400).json({ message: 'Select an approved student and a valid expiry date.' })
  }

  let client
  try {
    idSecret()
    client = await pool.connect()
    await client.query('BEGIN')

    const found = await client.query(
      `SELECT a.id, a.student_id, a.surname, a.first_name, a.other_names,
              a.selected_course, a.course_option, a.course_class_assigned,
              a.passport_photo_path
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

    const idResult = await client.query(
      "SELECT nextval(pg_get_serial_sequence('public.id_card_records', 'id')) AS id"
    )
    const cardId = idResult.rows[0].id
    const version = 1
    const token = makeToken(cardId, version)
    const fullName = [student.first_name, student.other_names, student.surname].filter(Boolean).join(' ')
    const programme = [courseNames[student.selected_course] || student.selected_course, student.course_option].filter(Boolean).join(' - ')
    const result = await client.query(
      `INSERT INTO public.id_card_records
       (id, holder_type, application_id, card_number, full_name, programme, level,
        photo_storage_path, valid_until, verification_token_hash, verification_version, created_by)
       VALUES ($1, 'student', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING id, holder_type, card_number, full_name, programme, level, valid_until, status, issued_at`,
      [cardId, applicationId, studentId, fullName, programme,
        level || student.course_class_assigned || 'Not specified',
        student.passport_photo_path, validUntil, hashToken(token), version, req.admin.id]
    )

    await client.query('COMMIT')
    return res.status(201).json({ message: 'Student ID registered successfully.', card: result.rows[0] })
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {})
    console.error('Student ID issue error:', error.message)
    return res.status(500).json({ message: 'Unable to issue the student ID. Check ID_CARD_QR_SECRET and database migration 010.' })
  } finally {
    if (client) client.release()
  }
})

router.post('/staff', (req, res, next) => {
  if (isBossDemoDeployment()) {
    return res.status(403).json({ message: 'Official staff ID issuance is disabled on the boss demonstration website. Use the Demo Test Card section.' })
  }
  upload.single('photo')(req, res, (error) => {
    if (error) {
      return res.status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({
        message: error.code === 'LIMIT_FILE_SIZE'
          ? 'Photograph must not exceed 5 MB.'
          : error.message,
      })
    }
    return next()
  })
}, async (req, res) => {
  const fullName = text(req.body?.fullName)
  const designation = text(req.body?.designation, 120)
  const department = text(req.body?.department, 120)
  const validUntil = dateOnly(req.body?.validUntil)
  if (!fullName || !designation || !department || !validUntil || !isTodayOrFuture(validUntil) || !req.file) {
    return res.status(400).json({ message: 'Complete all staff details and attach a passport photograph.' })
  }

  const photoType = identifyPhoto(req.file.buffer)
  if (!photoType || (photoType === 'jpg' && req.file.mimetype !== 'image/jpeg') ||
      (photoType === 'png' && req.file.mimetype !== 'image/png')) {
    return res.status(400).json({ message: 'The uploaded file is not a valid JPEG or PNG photograph.' })
  }

  let photoPath
  let client
  try {
    idSecret()
    const id = randomUUID()
    photoPath = `staff-id-photos/${id}.${photoType}`
    const uploaded = await storage().storage.from(BUCKET_NAME).upload(photoPath, req.file.buffer, {
      contentType: photoType === 'jpg' ? 'image/jpeg' : 'image/png',
      cacheControl: '3600',
      upsert: false,
    })
    if (uploaded.error) throw uploaded.error

    client = await pool.connect()
    await client.query('BEGIN')
    const cardIdResult = await client.query(
      "SELECT nextval(pg_get_serial_sequence('public.id_card_records', 'id')) AS id"
    )
    const cardId = cardIdResult.rows[0].id
    const seq = await client.query("SELECT nextval('public.staff_id_card_number_seq') AS n")
    const cardNumber = makeCardNumber('staff', seq.rows[0].n)
    const version = 1
    const token = makeToken(cardId, version)

    const result = await client.query(
      `INSERT INTO public.id_card_records
       (id, holder_type, card_number, full_name, designation, department,
        photo_storage_path, valid_until, verification_token_hash, verification_version, created_by)
       VALUES ($1, 'staff', $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id, holder_type, card_number, full_name, designation, department, valid_until, status, issued_at`,
      [cardId, cardNumber, fullName, designation, department, photoPath,
        validUntil, hashToken(token), version, req.admin.id]
    )
    await client.query('COMMIT')
    return res.status(201).json({ message: 'Staff ID registered successfully.', card: result.rows[0] })
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {})
    await removePhoto(photoPath)
    console.error('Staff ID issue error:', error.message)
    return res.status(500).json({ message: 'Unable to register the staff ID. Check ID_CARD_QR_SECRET and database migration 010.' })
  } finally {
    if (client) client.release()
  }
})

router.post('/demo/staff', (req, res, next) => {
  if (!demoModeEnabled()) {
    return res.status(404).json({ message: 'Local demonstration card testing is disabled.' })
  }
  upload.single('photo')(req, res, (error) => {
    if (error) {
      return res.status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({
        message: error.code === 'LIMIT_FILE_SIZE'
          ? 'Photograph must not exceed 5 MB.'
          : error.message,
      })
    }
    return next()
  })
}, async (req, res) => {
  if (!demoModeEnabled()) {
    return res.status(404).json({ message: 'Local demonstration card testing is disabled.' })
  }

  const fullName = text(req.body?.fullName)
  const designation = text(req.body?.designation, 120)
  const department = text(req.body?.department, 120)
  const validUntil = dateOnly(req.body?.validUntil)
  if (!fullName || !designation || !department || !validUntil || !isTodayOrFuture(validUntil) || !req.file) {
    return res.status(400).json({ message: 'Complete all demo details and attach a passport photograph.' })
  }

  const photoType = identifyPhoto(req.file.buffer)
  if (!photoType || (photoType === 'jpg' && req.file.mimetype !== 'image/jpeg') ||
      (photoType === 'png' && req.file.mimetype !== 'image/png')) {
    return res.status(400).json({ message: 'The uploaded file is not a valid JPEG or PNG photograph.' })
  }

  let photoPath
  let client
  try {
    idSecret()
    const id = randomUUID()
    photoPath = `demo-id-photos/${id}.${photoType}`
    const uploaded = await storage().storage.from(DEMO_PHOTO_BUCKET).upload(photoPath, req.file.buffer, {
      contentType: photoType === 'jpg' ? 'image/jpeg' : 'image/png',
      cacheControl: '3600',
      upsert: false,
    })
    if (uploaded.error) throw uploaded.error

    client = await pool.connect()
    await client.query('BEGIN')
    const cardIdResult = await client.query(
      "SELECT nextval(pg_get_serial_sequence('public.id_card_records', 'id')) AS id"
    )
    const cardId = cardIdResult.rows[0].id
    const seq = await client.query("SELECT nextval('public.staff_id_card_number_seq') AS n")
    const cardNumber = makeCardNumber('staff', seq.rows[0].n, true)
    const version = 1
    const token = makeToken(cardId, version)

    const result = await client.query(
      `INSERT INTO public.id_card_records
       (id, holder_type, card_number, full_name, designation, department,
        photo_storage_path, valid_until, verification_token_hash, verification_version,
        is_demo, created_by)
       VALUES ($1, 'staff', $2, $3, $4, $5, $6, $7, $8, $9, TRUE, $10)
       RETURNING id, holder_type, card_number, full_name, designation, department,
                 valid_until, status, is_demo, issued_at`,
      [cardId, cardNumber, fullName, designation, department, photoPath,
        validUntil, hashToken(token), version, req.admin.id]
    )
    await client.query('COMMIT')
    return res.status(201).json({
      message: 'Demonstration card created. It is permanently marked as non-official and cannot pass QR verification.',
      card: result.rows[0],
    })
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {})
    await removePhoto(photoPath, DEMO_PHOTO_BUCKET)
    console.error('Demo staff ID creation error:', error.message)
    return res.status(500).json({ message: 'Unable to create the demonstration card. Check local storage and ID-card configuration.' })
  } finally {
    if (client) client.release()
  }
})

router.post('/:id/refresh-verification', async (req, res) => {
  const id = Number(req.params.id)
  if (!Number.isSafeInteger(id) || id < 1) {
    return res.status(400).json({ message: 'Invalid ID card reference.' })
  }
  let client
  try {
    idSecret()
    client = await pool.connect()
    await client.query('BEGIN')
    const found = await client.query(
      'SELECT id, verification_version FROM public.id_card_records WHERE id = $1 AND status = \'active\' FOR UPDATE',
      [id]
    )
    if (!found.rows.length) {
      await client.query('ROLLBACK')
      return res.status(404).json({ message: 'Active ID card not found.' })
    }
    const version = Number(found.rows[0].verification_version) + 1
    const token = makeToken(id, version)
    const result = await client.query(
      `UPDATE public.id_card_records
       SET verification_version = $1, verification_token_hash = $2, updated_at = NOW()
       WHERE id = $3
       RETURNING id, card_number, valid_until`,
      [version, hashToken(token), id]
    )
    await client.query('COMMIT')
    return res.json({
      card: result.rows[0],
      verificationUrl: `${publicSiteUrl()}/verify-id/${token}`,
    })
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {})
    console.error('ID card QR refresh error:', error.message)
    return res.status(500).json({ message: 'Unable to refresh the verification QR code.' })
  } finally {
    if (client) client.release()
  }
})

router.patch('/:id/renew', async (req, res) => {
  const id = Number(req.params.id)
  const validUntil = dateOnly(req.body?.validUntil)
  if (!Number.isSafeInteger(id) || id < 1 || !validUntil) {
    return res.status(400).json({ message: 'Provide a valid card reference and expiry date in YYYY-MM-DD format.' })
  }
  if (validUntil < new Date().toISOString().slice(0, 10)) {
    return res.status(400).json({ message: 'The new expiry date must be today or a future date.' })
  }
  let client
  try {
    idSecret()
    client = await pool.connect()
    await client.query('BEGIN')
    const found = await client.query(
      "SELECT id, verification_version FROM public.id_card_records WHERE id = $1 AND status = 'active' FOR UPDATE",
      [id]
    )
    if (!found.rows.length) {
      await client.query('ROLLBACK')
      return res.status(404).json({ message: 'Active ID card not found.' })
    }
    const version = Number(found.rows[0].verification_version) + 1
    const token = makeToken(id, version)
    const updated = await client.query(
      `UPDATE public.id_card_records
       SET valid_until = $1, verification_version = $2,
           verification_token_hash = $3, updated_at = NOW()
       WHERE id = $4
       RETURNING id, holder_type, card_number, full_name, valid_until, status`,
      [validUntil, version, hashToken(token), id]
    )
    await client.query('COMMIT')
    return res.json({
      message: 'ID card renewed. The previous printed QR code is now invalid; download a new card PDF.',
      card: updated.rows[0],
    })
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {})
    console.error('ID card renewal error:', error.message)
    return res.status(500).json({ message: 'Unable to renew this ID card.' })
  } finally {
    if (client) client.release()
  }
})

router.get('/:id/pdf', async (req, res) => {
  const id = Number(req.params.id)
  if (!Number.isSafeInteger(id) || id < 1) {
    return res.status(400).json({ message: 'Invalid ID card reference.' })
  }
  try {
    const result = await pool.query(
      `SELECT id, holder_type, card_number, full_name, programme, level,
              designation, department, photo_storage_path, valid_until,
              status, is_demo, verification_version, verification_token_hash
       FROM public.id_card_records
       WHERE id = $1`,
      [id]
    )
    const card = result.rows[0]
    if (!card) return res.status(404).json({ message: 'ID card not found.' })
    if (card.status !== 'active') return res.status(409).json({ message: 'This ID card has been deactivated.' })

    const pdfBytes = await buildCardPdf(card)
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${card.card_number}.pdf"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    })
    return res.send(pdfBytes)
  } catch (error) {
    console.error('ID card PDF generation error:', error.message)
    return res.status(error.statusCode || 500).json({
      message: error.message || 'Unable to generate the ID card PDF.',
    })
  }
})

router.patch('/:id/revoke', async (req, res) => {
  const id = Number(req.params.id)
  if (!Number.isSafeInteger(id) || id < 1) {
    return res.status(400).json({ message: 'Invalid ID card reference.' })
  }
  try {
    const result = await pool.query(
      `UPDATE public.id_card_records
       SET status = 'revoked', revoked_at = NOW(), updated_at = NOW()
       WHERE id = $1 AND status = 'active'
       RETURNING id, card_number, status, revoked_at`,
      [id]
    )
    if (!result.rows.length) {
      return res.status(404).json({ message: 'Active ID card not found.' })
    }
    return res.json({ message: 'ID card deactivated successfully.', card: result.rows[0] })
  } catch (error) {
    console.error('ID card revocation error:', error.message)
    return res.status(500).json({ message: 'Unable to deactivate this ID card.' })
  }
})

router.get('/:id/photo', async (req, res) => {
  const id = Number(req.params.id)
  if (!Number.isSafeInteger(id) || id < 1) {
    return res.status(400).json({ message: 'Invalid ID card reference.' })
  }
  try {
    const found = await pool.query(
      'SELECT photo_storage_path, is_demo FROM public.id_card_records WHERE id = $1',
      [id]
    )
    if (!found.rows.length) return res.status(404).json({ message: 'ID card not found.' })
    const photoBucket = found.rows[0].is_demo ? DEMO_PHOTO_BUCKET : BUCKET_NAME
    const { data, error } = await storage().storage.from(photoBucket)
      .createSignedUrl(found.rows[0].photo_storage_path, 300)
    if (error || !data?.signedUrl) throw error || new Error('Unable to sign photo URL.')
    return res.json({ photoUrl: data.signedUrl, expiresIn: 300 })
  } catch (error) {
    console.error('ID card photo error:', error.message)
    return res.status(500).json({ message: 'Unable to retrieve the ID photograph.' })
  }
})

module.exports = router
