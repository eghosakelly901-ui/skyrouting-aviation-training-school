
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { API_BASE_URL } from '../api.js'
import './NewsManagement.css'

const emptyForm = {
  category: '',
  headline: '',
  summary: '',
  body: '',
  featured_image_path: null,
  featured_image_url: '',
}

function NewsManagement() {
  const navigate = useNavigate()

  const [articles, setArticles] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [deletingId, setDeletingId] = useState(null)

  const [editingId, setEditingId] = useState(null)
  const [previewArticle, setPreviewArticle] = useState(null)
  const [form, setForm] = useState(emptyForm)

  useEffect(() => {
    let active = true

    async function loadArticles() {
      setLoading(true)
      setError('')

      try {
        const response = await fetch(
          `${API_BASE_URL}/api/admin/news`,
          { credentials: 'include' }
        )

        if (response.status === 401) {
          navigate('/admin/login', { replace: true })
          return
        }

        const result = await response.json()

        if (!response.ok) {
          throw new Error(
            result.message || 'Unable to load News articles.'
          )
        }

        if (active) {
          setArticles(result.data || [])
        }
      } catch (err) {
        if (active) setError(err.message)
      } finally {
        if (active) setLoading(false)
      }
    }

    loadArticles()

    return () => {
      active = false
    }
  }, [navigate])

  function handleFormChange(event) {
    const { name, value } = event.target

    setForm((current) => ({
      ...current,
      [name]: value,
    }))
  }

  function resetForm() {
    setForm(emptyForm)
    setEditingId(null)
    setError('')
    setNotice('')
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')

    try {
      const url = editingId
        ? `${API_BASE_URL}/api/admin/news/${editingId}`
        : `${API_BASE_URL}/api/admin/news`

      const response = await fetch(url, {
        method: editingId ? 'PUT' : 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          category: form.category,
          headline: form.headline,
          summary: form.summary,
          body: form.body,
          featured_image_path: form.featured_image_path,
        }),
      })

      if (response.status === 401) {
        navigate('/admin/login', { replace: true })
        return
      }

      const result = await response.json()

      if (!response.ok) {
        throw new Error(
          result.message || 'Unable to save the News article.'
        )
      }

      if (editingId) {
        setArticles((current) =>
          current.map((article) =>
            article.id === editingId ? result.data : article
          )
        )
      } else {
        setArticles((current) => [result.data, ...current])
      }

      resetForm()
      setNotice(result.message || 'Article saved successfully.')
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  async function handleImageUpload(event) {
    const file = event.target.files?.[0]

    if (!file) return

    setUploading(true)
    setError('')
    setNotice('')

    try {
      const imageData = new FormData()
      imageData.append('image', file)

      const response = await fetch(
        `${API_BASE_URL}/api/admin/news/images/upload`,
        {
          method: 'POST',
          credentials: 'include',
          body: imageData,
        }
      )

      if (response.status === 401) {
        navigate('/admin/login', { replace: true })
        return
      }

      const result = await response.json()

      if (!response.ok) {
        throw new Error(
          result.message || 'Unable to upload the featured image.'
        )
      }

      setForm((current) => ({
        ...current,
        featured_image_path: result.data.featured_image_path,
        featured_image_url: result.data.featured_image_url,
      }))

      setNotice('Featured image uploaded successfully.')
    } catch (err) {
      setError(err.message)
    } finally {
      setUploading(false)
      event.target.value = ''
    }
  }

  async function handleEdit(article) {
    setError('')
    setNotice('')

    try {
      const response = await fetch(
        `${API_BASE_URL}/api/admin/news/${article.id}`,
        { credentials: 'include' }
      )

      if (response.status === 401) {
        navigate('/admin/login', { replace: true })
        return
      }

      const result = await response.json()

      if (!response.ok) {
        throw new Error(
          result.message || 'Unable to load this article.'
        )
      }

      const selected = result.data

      setEditingId(selected.id)
      setForm({
        category: selected.category || '',
        headline: selected.headline || '',
        summary: selected.summary || '',
        body: selected.body || '',
        featured_image_path: selected.featured_image_path || null,
        featured_image_url: selected.featured_image_url || '',
      })

      setPreviewArticle(null)
    } catch (err) {
      setError(err.message)
    }
  }

  async function handlePublish(article) {
    setError('')
    setNotice('')

    try {
      const response = await fetch(
        `${API_BASE_URL}/api/admin/news/${article.id}/publish`,
        {
          method: 'PATCH',
          credentials: 'include',
        }
      )

      if (response.status === 401) {
        navigate('/admin/login', { replace: true })
        return
      }

      const result = await response.json()

      if (!response.ok) {
        throw new Error(
          result.message || 'Unable to publish this article.'
        )
      }

      setArticles((current) =>
        current.map((item) =>
          item.id === article.id ? result.data : item
        )
      )

      setNotice('Article published successfully.')
    } catch (err) {
      setError(err.message)
    }
  }

  async function handleUnpublish(article) {
    setError('')
    setNotice('')

    try {
      const response = await fetch(
        `${API_BASE_URL}/api/admin/news/${article.id}/unpublish`,
        {
          method: 'PATCH',
          credentials: 'include',
        }
      )

      if (response.status === 401) {
        navigate('/admin/login', { replace: true })
        return
      }

      const result = await response.json()

      if (!response.ok) {
        throw new Error(
          result.message || 'Unable to unpublish this article.'
        )
      }

      setArticles((current) =>
        current.map((item) =>
          item.id === article.id ? result.data : item
        )
      )

      setNotice('Article moved back to drafts.')
    } catch (err) {
      setError(err.message)
    }
  }

  async function handleDelete(article) {
    const confirmed = window.confirm(
      `Delete "${article.headline}" permanently?`
    )

    if (!confirmed) return

    setDeletingId(article.id)
    setError('')
    setNotice('')

    try {
      const response = await fetch(
        `${API_BASE_URL}/api/admin/news/${article.id}`,
        {
          method: 'DELETE',
          credentials: 'include',
        }
      )

      if (response.status === 401) {
        navigate('/admin/login', { replace: true })
        return
      }

      const result = await response.json()

      if (!response.ok) {
        throw new Error(
          result.message || 'Unable to delete this article.'
        )
      }

      setArticles((current) =>
        current.filter((item) => item.id !== article.id)
      )

      if (editingId === article.id) resetForm()

      setNotice('Article deleted successfully.')
    } catch (err) {
      setError(err.message)
    } finally {
      setDeletingId(null)
    }
  }

  function handlePreview() {
    setPreviewArticle({
      ...form,
      id: editingId,
      status: 'draft',
    })
  }

  return (
    <section className="admin-enquiries-section admin-news-section">
      <div className="admin-section-heading">
        <div>
          <h3>News Management</h3>
          <p>
            Create, edit, preview and publish official school news.
          </p>
        </div>

        <span>{articles.length} article(s)</span>
      </div>

      {error && (
        <p className="admin-dashboard-error" role="alert">
          {error}
        </p>
      )}

      {notice && (
        <p className="admin-news-notice" role="status">
          {notice}
        </p>
      )}

      <form className="admin-news-form" onSubmit={handleSubmit}>
        <h4>{editingId ? 'Edit News Article' : 'Create News Article'}</h4>

        <label htmlFor="news-category">Category</label>
        <input
          id="news-category"
          name="category"
          value={form.category}
          onChange={handleFormChange}
          maxLength={80}
          placeholder="e.g. School Announcement"
          required
        />

        <label htmlFor="news-headline">Headline</label>
        <input
          id="news-headline"
          name="headline"
          value={form.headline}
          onChange={handleFormChange}
          maxLength={200}
          placeholder="Enter article headline"
          required
        />

        <label htmlFor="news-summary">Short Summary</label>
        <textarea
          id="news-summary"
          name="summary"
          value={form.summary}
          onChange={handleFormChange}
          maxLength={500}
          rows={3}
          placeholder="Write a short article summary"
          required
        />

        <label htmlFor="news-body">Full Story</label>
        <textarea
          id="news-body"
          name="body"
          value={form.body}
          onChange={handleFormChange}
          rows={8}
          maxLength={50000}
          placeholder="Write the full article here"
          required
        />

        <label htmlFor="news-image">Featured Photo</label>
        <input
          id="news-image"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={handleImageUpload}
          disabled={uploading}
        />

        {uploading && <p>Uploading featured image...</p>}

        {form.featured_image_url && (
          <img
            className="admin-news-image-preview"
            src={form.featured_image_url}
            alt="News featured preview"
          />
        )}

        <div className="admin-news-form-actions">
          <button type="submit" disabled={saving || uploading}>
            {saving
              ? 'Saving...'
              : editingId
                ? 'Save Changes'
                : 'Save Draft'}
          </button>

          <button
            type="button"
            onClick={handlePreview}
            disabled={saving || uploading}
          >
            Preview
          </button>

          {editingId && (
            <button type="button" onClick={resetForm}>
              Cancel Edit
            </button>
          )}
        </div>
      </form>

      {previewArticle && (
        <div className="admin-news-preview">
          <h4>Article Preview — Draft</h4>
          {previewArticle.featured_image_url && (
            <img
              src={previewArticle.featured_image_url}
              alt="Featured article"
            />
          )}
          <p>{previewArticle.category}</p>
          <h3>{previewArticle.headline}</h3>
          <p>{previewArticle.summary}</p>
          <div className="admin-news-preview-body">
            {previewArticle.body}
          </div>
          <button
            type="button"
            onClick={() => setPreviewArticle(null)}
          >
            Close Preview
          </button>
        </div>
      )}

      <div className="admin-news-articles">
        <h4>All News Articles</h4>

        {loading ? (
          <p>Loading News articles...</p>
        ) : articles.length === 0 ? (
          <p className="admin-empty">
            No News articles have been created yet.
          </p>
        ) : (
          articles.map((article) => (
            <article
              className="admin-news-article-row"
              key={article.id}
            >
              <div>
                <strong>{article.headline}</strong>
                <p>{article.category}</p>
                <span>
                  {article.status === 'published'
                    ? 'Published'
                    : 'Draft'}
                </span>
              </div>

              <div className="admin-news-row-actions">
                <button
                  type="button"
                  onClick={() => handleEdit(article)}
                >
                  Edit
                </button>

                <button
                  type="button"
                  onClick={() => setPreviewArticle(article)}
                >
                  Preview
                </button>

                {article.status === 'published' ? (
                  <button
                    type="button"
                    onClick={() => handleUnpublish(article)}
                  >
                    Unpublish
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handlePublish(article)}
                  >
                    Publish
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleDelete(article)}
                  disabled={deletingId === article.id}
                >
                  {deletingId === article.id ? 'Deleting...' : 'Delete'}
                </button>
              </div>
            </article>
          ))
        )}
      </div>
    </section>
  )
}

export default NewsManagement
