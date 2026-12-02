const express = require('express')
const { createClient } = require('@supabase/supabase-js')

const pool = require('../db')

const router = express.Router()

const BUCKET_NAME = 'news-images'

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

function addImageUrl(article) {
  if (!article.featured_image_path) {
    return {
      ...article,
      featured_image_url: null,
    }
  }

  const supabase = getSupabaseClient()

  const { data } = supabase.storage
    .from(BUCKET_NAME)
    .getPublicUrl(article.featured_image_path)

  return {
    ...article,
    featured_image_url: data.publicUrl,
  }
}

// Retrieve published articles for the public website.
router.get('/', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT
          slug,
          category,
          headline,
          summary,
          body,
          featured_image_path,
          published_at
       FROM public.news_articles
       WHERE status = 'published'
         AND published_at IS NOT NULL
       ORDER BY published_at DESC, id DESC
       LIMIT 50`
    )

    const articles = result.rows.map(addImageUrl)

    return res.status(200).json({
      message: 'Published news articles retrieved successfully.',
      data: articles,
    })
  } catch (error) {
    console.error('Public news retrieval error:', error.message)

    return res.status(500).json({
      message: 'Unable to retrieve published news articles.',
    })
  }
})

// Retrieve one published article by its slug.
router.get('/:slug', async (req, res) => {
  const slug = req.params.slug

  if (
    typeof slug !== 'string' ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)
  ) {
    return res.status(400).json({
      message: 'Invalid news article reference.',
    })
  }

  try {
    const result = await pool.query(
      `SELECT
          slug,
          category,
          headline,
          summary,
          body,
          featured_image_path,
          published_at
       FROM public.news_articles
       WHERE slug = $1
         AND status = 'published'
         AND published_at IS NOT NULL
       LIMIT 1`,
      [slug]
    )

    const article = result.rows[0]

    if (!article) {
      return res.status(404).json({
        message: 'Published news article not found.',
      })
    }

    return res.status(200).json({
      message: 'News article retrieved successfully.',
      data: addImageUrl(article),
    })
  } catch (error) {
    console.error('Public news article error:', error.message)

    return res.status(500).json({
      message: 'Unable to retrieve this news article.',
    })
  }
})

module.exports = router
