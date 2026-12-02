const express = require('express')
const { createClient } = require('@supabase/supabase-js')

const pool = require('../db')
const { requireAdmin } = require('../auth')

const router = express.Router()

const BUCKET_NAME = 'news-images'
const MAX_BODY_LENGTH = 50000

let supabaseClient = null

function getSupabaseClient() {
  if (!process.env.SUPABASE_URL ||
      !process.env.SUPABASE_SECRET_KEY) {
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

function getValidId(value) {
  const id = Number(value)

  return Number.isSafeInteger(id) && id > 0 ? id : null
}

function getText(value, maxLength) {
  if (typeof value !== 'string') return null

  const text = value.trim()

  return text && text.length <= maxLength ? text : null
}

function makeSlug(value) {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 180)
    .replace(/-+$/g, '')
}

function isValidImagePath(value) {
  return typeof value === 'string' &&
    /^news\/[A-Za-z0-9_-]+\.(jpg|png|webp)$/.test(value)
}

function addImageUrl(article) {
  if (!article.featured_image_path) {
    return {
      ...article,
      featured_image_url: null,
    }
  }

  const { data } = getSupabaseClient().storage
    .from(BUCKET_NAME)
    .getPublicUrl(article.featured_image_path)

  return {
    ...article,
    featured_image_url: data.publicUrl,
  }
}

async function removeStoredImage(path) {
  if (!isValidImagePath(path)) return

  try {
    const { error } = await getSupabaseClient().storage
      .from(BUCKET_NAME)
      .remove([path])

    if (error) {
      console.error('News image cleanup error:', error.message)
    }
  } catch (error) {
    console.error('News image cleanup error:', error.message)
  }
}

const articleFields = `
  id,
  slug,
  category,
  headline,
  summary,
  body,
  featured_image_path,
  status,
  published_at,
  created_by,
  updated_by,
  created_at,
  updated_at
`

// Retrieve all articles, including drafts, for administrators.
router.get('/', requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT ${articleFields}
       FROM public.news_articles
       ORDER BY updated_at DESC, id DESC
       LIMIT 200`
    )

    return res.status(200).json({
      message: 'News articles retrieved successfully.',
      data: result.rows.map(addImageUrl),
    })
  } catch (error) {
    console.error('Admin news retrieval error:', error.message)

    return res.status(500).json({
      message: 'Unable to retrieve news articles.',
    })
  }
})

// Retrieve one article, including its draft body, for preview and editing.
router.get('/:id', requireAdmin, async (req, res) => {
  const id = getValidId(req.params.id)

  if (!id) {
    return res.status(400).json({
      message: 'Invalid news article reference.',
    })
  }

  try {
    const result = await pool.query(
      `SELECT ${articleFields}
       FROM public.news_articles
       WHERE id = $1`,
      [id]
    )

    if (!result.rows[0]) {
      return res.status(404).json({
        message: 'News article not found.',
      })
    }

    return res.status(200).json({
      message: 'News article retrieved successfully.',
      data: addImageUrl(result.rows[0]),
    })
  } catch (error) {
    console.error('Admin news article error:', error.message)

    return res.status(500).json({
      message: 'Unable to retrieve this news article.',
    })
  }
})

// Create a new article as a draft.
router.post('/', requireAdmin, async (req, res) => {
  const category = getText(req.body?.category, 80)
  const headline = getText(req.body?.headline, 200)
  const summary = getText(req.body?.summary, 500)
  const body = getText(req.body?.body, MAX_BODY_LENGTH)
  const imagePath = req.body?.featured_image_path ?? null

  if (!category || !headline || !summary || !body) {
    return res.status(400).json({
      message:
        'Please provide a valid category, headline, summary and full story.',
    })
  }

  if (imagePath !== null && !isValidImagePath(imagePath)) {
    return res.status(400).json({
      message: 'Invalid featured image reference.',
    })
  }

  const baseSlug = makeSlug(headline)

  if (!baseSlug) {
    return res.status(400).json({
      message: 'The headline cannot be converted into a valid article URL.',
    })
  }

  try {
    let slug = baseSlug
    let suffix = 2

    while (true) {
      const existing = await pool.query(
        `SELECT id
         FROM public.news_articles
         WHERE slug = $1`,
        [slug]
      )

      if (existing.rows.length === 0) break

      slug = `${baseSlug}-${suffix}`
      suffix += 1
    }

    const result = await pool.query(
      `INSERT INTO public.news_articles (
          slug,
          category,
          headline,
          summary,
          body,
          featured_image_path,
          status,
          created_by,
          updated_by
       )
       VALUES ($1, $2, $3, $4, $5, $6, 'draft', $7, $7)
       RETURNING ${articleFields}`,
      [
        slug,
        category,
        headline,
        summary,
        body,
        imagePath,
        req.admin.id,
      ]
    )

    return res.status(201).json({
      message: 'News article saved as a draft.',
      data: addImageUrl(result.rows[0]),
    })
  } catch (error) {
    console.error('Admin news creation error:', error.message)

    return res.status(500).json({
      message: 'Unable to create the news article.',
    })
  }
})

// Edit an existing article without publishing it.
router.put('/:id', requireAdmin, async (req, res) => {
  const id = getValidId(req.params.id)

  const category = getText(req.body?.category, 80)
  const headline = getText(req.body?.headline, 200)
  const summary = getText(req.body?.summary, 500)
  const body = getText(req.body?.body, MAX_BODY_LENGTH)

  const hasImagePath =
    Object.prototype.hasOwnProperty.call(
      req.body || {},
      'featured_image_path'
    )

  const imagePath = hasImagePath
    ? req.body.featured_image_path
    : undefined

  if (!id) {
    return res.status(400).json({
      message: 'Invalid news article reference.',
    })
  }

  if (!category || !headline || !summary || !body) {
    return res.status(400).json({
      message: 'Please provide valid article details.',
    })
  }

  if (
    hasImagePath &&
    imagePath !== null &&
    !isValidImagePath(imagePath)
  ) {
    return res.status(400).json({
      message: 'Invalid featured image reference.',
    })
  }

  let client
  let transactionOpen = false
  let commitAttempted = false
  let oldImagePath = null

  try {
    client = await pool.connect()

    await client.query('BEGIN')
    transactionOpen = true

    const currentResult = await client.query(
      `SELECT featured_image_path
       FROM public.news_articles
       WHERE id = $1
       FOR UPDATE`,
      [id]
    )

    if (!currentResult.rows[0]) {
      await client.query('ROLLBACK')
      transactionOpen = false

      return res.status(404).json({
        message: 'News article not found.',
      })
    }

    oldImagePath = currentResult.rows[0].featured_image_path

    const result = await client.query(
      `UPDATE public.news_articles
       SET
          category = $1,
          headline = $2,
          summary = $3,
          body = $4,
          featured_image_path = CASE
            WHEN $5::boolean THEN $6::text
            ELSE featured_image_path
          END,
          updated_by = $7,
          updated_at = NOW()
       WHERE id = $8
       RETURNING ${articleFields}`,
      [
        category,
        headline,
        summary,
        body,
        hasImagePath,
        hasImagePath ? imagePath : null,
        req.admin.id,
        id,
      ]
    )

    commitAttempted = true
    await client.query('COMMIT')
    transactionOpen = false

    const savedArticle = result.rows[0]
    const newImagePath = savedArticle.featured_image_path

    if (
      oldImagePath &&
      oldImagePath !== newImagePath
    ) {
      await removeStoredImage(oldImagePath)
    }

    return res.status(200).json({
      message: 'News article updated successfully.',
      data: addImageUrl(savedArticle),
    })
  } catch (error) {
    if (transactionOpen && client) {
      await client.query('ROLLBACK').catch(() => {})
    }

    console.error('Admin news update error:', error.message)

    return res.status(500).json({
      message: commitAttempted
        ? 'The save outcome could not be confirmed. Refresh the article before trying again.'
        : 'Unable to update the news article.',
    })
  } finally {
    if (client) client.release()
  }
})

// Publish an article.
router.patch('/:id/publish', requireAdmin, async (req, res) => {
  const id = getValidId(req.params.id)

  if (!id) {
    return res.status(400).json({
      message: 'Invalid news article reference.',
    })
  }

  try {
    const result = await pool.query(
      `UPDATE public.news_articles
       SET
          status = 'published',
          published_at = NOW(),
          updated_by = $1,
          updated_at = NOW()
       WHERE id = $2
       RETURNING ${articleFields}`,
      [req.admin.id, id]
    )

    if (!result.rows[0]) {
      return res.status(404).json({
        message: 'News article not found.',
      })
    }

    return res.status(200).json({
      message: 'News article published successfully.',
      data: addImageUrl(result.rows[0]),
    })
  } catch (error) {
    console.error('Admin news publishing error:', error.message)

    return res.status(500).json({
      message: 'Unable to publish the news article.',
    })
  }
})

// Unpublish an article. Its previous publication date is retained.
router.patch('/:id/unpublish', requireAdmin, async (req, res) => {
  const id = getValidId(req.params.id)

  if (!id) {
    return res.status(400).json({
      message: 'Invalid news article reference.',
    })
  }

  try {
    const result = await pool.query(
      `UPDATE public.news_articles
       SET
          status = 'draft',
          updated_by = $1,
          updated_at = NOW()
       WHERE id = $2
       RETURNING ${articleFields}`,
      [req.admin.id, id]
    )

    if (!result.rows[0]) {
      return res.status(404).json({
        message: 'News article not found.',
      })
    }

    return res.status(200).json({
      message: 'News article moved back to drafts.',
      data: addImageUrl(result.rows[0]),
    })
  } catch (error) {
    console.error('Admin news unpublishing error:', error.message)

    return res.status(500).json({
      message: 'Unable to unpublish the news article.',
    })
  }
})

// Delete an article, then safely clean up its featured image.
router.delete('/:id', requireAdmin, async (req, res) => {
  const id = getValidId(req.params.id)

  if (!id) {
    return res.status(400).json({
      message: 'Invalid news article reference.',
    })
  }

  try {
    const result = await pool.query(
      `DELETE FROM public.news_articles
       WHERE id = $1
       RETURNING featured_image_path`,
      [id]
    )

    if (!result.rows[0]) {
      return res.status(404).json({
        message: 'News article not found.',
      })
    }

    await removeStoredImage(result.rows[0].featured_image_path)

    return res.status(200).json({
      message: 'News article deleted successfully.',
    })
  } catch (error) {
    console.error('Admin news deletion error:', error.message)

    return res.status(500).json({
      message: 'Unable to delete the news article.',
    })
  }
})

module.exports = router
