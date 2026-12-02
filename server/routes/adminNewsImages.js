
const express = require('express')
const multer = require('multer')
const { randomUUID } = require('node:crypto')
const { createClient } = require('@supabase/supabase-js')

const { requireAdmin } = require('../auth')

const router = express.Router()

const BUCKET_NAME = 'news-images'
const MAX_FILE_SIZE = 5 * 1024 * 1024

const allowedMimeTypes = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
])

let supabaseClient = null

function getSupabaseClient() {
  if (
    !process.env.SUPABASE_URL ||
    !process.env.SUPABASE_SECRET_KEY
  ) {
    throw new Error('News image storage configuration is missing.')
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

function identifyImage(buffer) {
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return {
      mimeType: 'image/jpeg',
      extension: 'jpg',
    }
  }

  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
    )
  ) {
    return {
      mimeType: 'image/png',
      extension: 'png',
    }
  }

  if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return {
      mimeType: 'image/webp',
      extension: 'webp',
    }
  }

  return null
}

const upload = multer({
  storage: multer.memoryStorage(),

  limits: {
    fileSize: MAX_FILE_SIZE,
    files: 1,
    fields: 0,
    parts: 1,
  },

  fileFilter(req, file, callback) {
    if (!allowedMimeTypes.has(file.mimetype)) {
      return callback(
        new Error('Only JPEG, PNG and WebP images are allowed.')
      )
    }

    callback(null, true)
  },
})

// Upload a featured image for an authenticated administrator.
router.post('/upload', requireAdmin, (req, res, next) => {
  upload.single('image')(req, res, (error) => {
    if (error) {
      const status =
        error.code === 'LIMIT_FILE_SIZE' ? 413 : 400

      return res.status(status).json({
        message:
          status === 413
            ? 'The featured image must not exceed 5 MB.'
            : error.message,
      })
    }

    next()
  })
}, async (req, res) => {
  if (!req.file) {
    return res.status(400).json({
      message: 'Please select a featured image.',
    })
  }

  const image = identifyImage(req.file.buffer)

  if (!image || image.mimeType !== req.file.mimetype) {
    return res.status(400).json({
      message: 'The uploaded file is not a valid supported image.',
    })
  }

  let uploadedPath = null

  try {
    const supabase = getSupabaseClient()

    uploadedPath = `news/${randomUUID()}.${image.extension}`

    const { error: uploadError } = await supabase.storage
      .from(BUCKET_NAME)
      .upload(uploadedPath, req.file.buffer, {
        contentType: image.mimeType,
        cacheControl: '3600',
        upsert: false,
      })

    if (uploadError) {
      throw new Error('Unable to store the featured image.')
    }

    const { data } = supabase.storage
      .from(BUCKET_NAME)
      .getPublicUrl(uploadedPath)

    return res.status(201).json({
      message: 'News featured image uploaded successfully.',
      data: {
        featured_image_path: uploadedPath,
        featured_image_url: data.publicUrl,
      },
    })
  } catch (error) {
    if (uploadedPath) {
      try {
        await getSupabaseClient()
          .storage
          .from(BUCKET_NAME)
          .remove([uploadedPath])
      } catch (cleanupError) {
        console.error(
          'News image cleanup error:',
          cleanupError.message
        )
      }
    }

    console.error('News image upload error:', error.message)

    return res.status(502).json({
      message: 'Unable to upload the News featured image.',
    })
  }
})

module.exports = router
