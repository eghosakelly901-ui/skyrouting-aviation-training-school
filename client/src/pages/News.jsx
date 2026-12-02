import { useEffect, useState } from 'react'
import { API_BASE_URL } from '../api.js'
import './News.css'

function News() {
  const [articles, setArticles] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [expandedSlug, setExpandedSlug] = useState(null)

  useEffect(() => {
    let active = true

    async function loadNews() {
      try {
        const response = await fetch(
          `${API_BASE_URL}/api/news`
        )

        const result = await response.json()

        if (!response.ok) {
          throw new Error(
            result.message || 'Unable to load News articles.'
          )
        }

        if (active) {
          setArticles(result.data || [])
        }
      } catch {
        if (active) {
          setError(
            'News updates are temporarily unavailable. Please check back later.'
          )
        }
      } finally {
        if (active) {
          setLoading(false)
        }
      }
    }

    loadNews()

    return () => {
      active = false
    }
  }, [])

  function formatDate(value) {
    if (!value) return ''

    const date = new Date(value)

    if (Number.isNaN(date.getTime())) return ''

    return date.toLocaleDateString('en-NG', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    })
  }

  return (
    <section className="news-section" id="news">
      <div className="news-heading">
        <p className="section-label">NEWS & UPDATES</p>

        <h2>Latest News from Skyrouting</h2>

        <p>
          Stay informed about school announcements,
          admission information, aviation training
          programmes and other important updates.
        </p>
      </div>

      {loading ? (
        <div className="news-empty-state">
          <p>Loading official News updates...</p>
        </div>
      ) : error ? (
        <div className="news-empty-state" role="alert">
          <p>{error}</p>
        </div>
      ) : articles.length === 0 ? (
        <div className="news-empty-state">
          <h3>Official Updates Coming Soon</h3>

          <p>
            School announcements, training updates and
            admission notices will be published here.
            Please check back for the latest information.
          </p>
        </div>
      ) : (
        <div className="news-grid">
          {articles.map((article) => {
            const isExpanded =
              expandedSlug === article.slug

            return (
              <article
                className="news-card"
                key={article.slug}
              >
                {article.featured_image_url && (
                  <img
                    className="news-card-image"
                    src={article.featured_image_url}
                    alt={article.headline}
                    loading="lazy"
                  />
                )}

                <div className="news-card-content">
                  <p className="news-card-category">
                    {article.category}
                  </p>

                  <h3>{article.headline}</h3>

                  <p className="news-card-date">
                    {formatDate(article.published_at)}
                  </p>

                  <p className="news-card-summary">
                    {article.summary}
                  </p>

                  {isExpanded && (
                    <div className="news-card-body">
                      {article.body}
                    </div>
                  )}

                  <button
                    type="button"
                    className="news-read-more"
                    onClick={() =>
                      setExpandedSlug(
                        isExpanded ? null : article.slug
                      )
                    }
                  >
                    {isExpanded ? 'Show Less' : 'Read More'}
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}

export default News