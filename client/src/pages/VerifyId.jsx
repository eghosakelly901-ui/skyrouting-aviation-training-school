import { useEffect, useState } from 'react'
import { useParams, Link } from 'react-router'
import { API_BASE_URL } from '../api.js'
import './VerifyId.css'

function VerifyId() {
  const { token } = useParams()
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    fetch(`${API_BASE_URL}/api/id-cards/verify/${encodeURIComponent(token || '')}`)
      .then(async response => {
        const data = await response.json()
        if (!response.ok) throw new Error(data.message || 'Unable to verify this ID card.')
        return data
      })
      .then(data => { if (active) setResult(data) })
      .catch(err => { if (active) setError(err.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [token])

  return <main className="verify-id-page">
    <section className="verify-id-card">
      <div className="verify-id-brand">SKYROUTING <small>AVIATION TRAINING SCHOOL LTD/GTE</small></div>
      <h1>ID CARD VERIFICATION</h1>
      {loading ? <p>Checking ID card record...</p> : error ? <p className="verify-id-error" role="alert">{error}</p> : <>
        <div className={result.isValid ? 'verify-id-status valid' : 'verify-id-status invalid'}>{result.status}</div>
        <p className="verify-id-caption">{result.isValid ? 'This card matches a record in the Skyrouting ID register.' : 'This card is not currently valid. Contact the school administration for confirmation.'}</p>
        <dl>
          <dt>Card type</dt><dd>{result.card.type === 'staff' ? 'Staff' : 'Student'}</dd>
          <dt>Name</dt><dd>{result.card.name}</dd>
          <dt>ID number</dt><dd>{result.card.number}</dd>
          {result.card.programme && <><dt>Programme</dt><dd>{result.card.programme}</dd></>}
          {result.card.level && <><dt>Level</dt><dd>{result.card.level}</dd></>}
          {result.card.designation && <><dt>Designation</dt><dd>{result.card.designation}</dd></>}
          {result.card.department && <><dt>Department</dt><dd>{result.card.department}</dd></>}
          <dt>Valid until</dt><dd>{new Date(result.card.validUntil).toLocaleDateString()}</dd>
        </dl>
      </>}
      <footer>TRAIN • PREPARE • TAKE OFF</footer>
      <Link to="/">Return to Skyrouting website</Link>
    </section>
  </main>
}
export default VerifyId
