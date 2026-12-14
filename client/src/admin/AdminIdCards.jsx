import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { API_BASE_URL } from '../api.js'
import './AdminIdCards.css'

const emptyStaff = { fullName: '', designation: '', department: '', validUntil: '' }
const emptyDemoStaff = { fullName: 'DEMO PERSON', designation: 'DEMO TRAINEE', department: 'DEMONSTRATION', validUntil: '' }

function AdminIdCards() {
  const navigate = useNavigate()
  const [cards, setCards] = useState([])
  const [students, setStudents] = useState([])
  const [staff, setStaff] = useState(emptyStaff)
  const [photo, setPhoto] = useState(null)
  const [demoEnabled, setDemoEnabled] = useState(false)
  const [demoStaff, setDemoStaff] = useState(emptyDemoStaff)
  const [demoPhoto, setDemoPhoto] = useState(null)
  const [demoPhotoInputKey, setDemoPhotoInputKey] = useState(0)
  const [photoInputKey, setPhotoInputKey] = useState(0)
  const [studentId, setStudentId] = useState('')
  const [studentLevel, setStudentLevel] = useState('')
  const [studentExpiry, setStudentExpiry] = useState('')
  const [issued, setIssued] = useState(null)
  const [issuedPhoto, setIssuedPhoto] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [mode, setMode] = useState('students')

  const authFetch = useCallback(async (path, options = {}) => {
    const response = await fetch(`${API_BASE_URL}/api/admin/id-cards${path}`, {
      credentials: 'include',
      ...options,
    })
    if (response.status === 401) {
      navigate('/admin/login', { replace: true })
      throw new Error('Your administrator session has expired.')
    }
    const result = await response.json()
    if (!response.ok) throw new Error(result.message || 'The request could not be completed.')
    return result
  }, [navigate])

  const loadRegister = useCallback(async () => {
    const [cardResult, studentResult] = await Promise.all([
      authFetch(''),
      authFetch('/eligible-students'),
    ])
    setCards(cardResult.cards || [])
    setStudents(studentResult.students || [])
  }, [authFetch])

  const refresh = useCallback(async () => {
    setError('')
    try {
      await loadRegister()
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [loadRegister])

  useEffect(() => {
    let cancelled = false

    Promise.all([
      authFetch(''),
      authFetch('/eligible-students'),
      authFetch('/demo/status'),
    ])
      .then(([cardResult, studentResult, demoResult]) => {
        if (cancelled) return
        setCards(cardResult.cards || [])
        setStudents(studentResult.students || [])
        setDemoEnabled(demoResult.enabled === true)
      })
      .catch(err => {
        if (!cancelled) setError(err.message)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [authFetch])

  async function issueStudent(event) {
    event.preventDefault()
    setSaving(true); setError(''); setNotice(''); setIssued(null)
    try {
      const result = await authFetch('/students', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ applicationId: Number(studentId), validUntil: studentExpiry, level: studentLevel }),
      })
      setIssued({ ...result.card })
      setNotice(result.message)
      try {
        const photoResult = await authFetch(`/${result.card.id}/photo`)
        setIssuedPhoto(photoResult.photoUrl)
      } catch (photoError) {
        setError(`ID created, but its photo preview could not be loaded: ${photoError.message}`)
      }
      await refresh()
    } catch (err) { setError(err.message) } finally { setSaving(false) }
  }

  async function issueStaff(event) {
    event.preventDefault()
    setSaving(true); setError(''); setNotice(''); setIssued(null)
    try {
      const body = new FormData()
      Object.entries(staff).forEach(([key, value]) => body.append(key, value))
      body.append('photo', photo)
      const result = await authFetch('/staff', { method: 'POST', body })
      setIssued({ ...result.card })
      setNotice(result.message)
      try {
        const photoResult = await authFetch(`/${result.card.id}/photo`)
        setIssuedPhoto(photoResult.photoUrl)
      } catch (photoError) {
        setError(`ID created, but its photo preview could not be loaded: ${photoError.message}`)
      }
      setStaff(emptyStaff); setPhoto(null); setPhotoInputKey(value => value + 1)
      await refresh()
    } catch (err) { setError(err.message) } finally { setSaving(false) }
  }

  async function issueDemoStaff(event) {
    event.preventDefault()
    if (!demoEnabled) return
    setSaving(true); setError(''); setNotice(''); setIssued(null)
    try {
      const body = new FormData()
      Object.entries(demoStaff).forEach(([key, value]) => body.append(key, value))
      body.append('photo', demoPhoto)
      const result = await authFetch('/demo/staff', { method: 'POST', body })
      setIssued({ ...result.card })
      setIssuedPhoto('')
      setNotice(result.message)
      try {
        const photoResult = await authFetch(`/${result.card.id}/photo`)
        setIssuedPhoto(photoResult.photoUrl)
      } catch (photoError) {
        setError(`Demo card created, but its photo preview could not be loaded: ${photoError.message}`)
      }
      setDemoStaff(emptyDemoStaff); setDemoPhoto(null); setDemoPhotoInputKey(value => value + 1)
      await refresh()
    } catch (err) { setError(err.message) } finally { setSaving(false) }
  }

  async function revoke(card) {
    if (!window.confirm(`Deactivate ID ${card.card_number}? Its QR verification will no longer be valid.`)) return
    try {
      const result = await authFetch(`/${card.id}/revoke`, { method: 'PATCH' })
      setNotice(result.message); await refresh()
      if (issued?.id === card.id) setIssued(null)
    } catch (err) { setError(err.message) }
  }

  async function renewCard(card) {
    const currentDate = String(card.valid_until).slice(0, 10)
    const nextDate = window.prompt(
      `Enter the new expiry date for ${card.card_number} (YYYY-MM-DD). The old printed QR will stop working.`,
      currentDate
    )
    if (nextDate === null) return
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
      setError('Enter the expiry date in YYYY-MM-DD format.')
      return
    }
    try {
      const result = await authFetch(`/${card.id}/renew`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ validUntil: nextDate }),
      })
      setNotice(result.message)
      await refresh()
      await downloadPdf(card)
    } catch (err) { setError(err.message) }
  }

  async function replaceQr(card) {
    const confirmed = window.confirm(
      `Replace the QR code for ${card.card_number}? All previously printed copies will stop verifying.`
    )
    if (!confirmed) return
    try {
      await authFetch(`/${card.id}/refresh-verification`, { method: 'POST' })
      setNotice('A new verification QR has been created. Download and print the replacement card.')
      await downloadPdf(card)
      await refresh()
    } catch (err) { setError(err.message) }
  }

  async function showCard(card) {
    setIssued({ ...card })
    setIssuedPhoto('')
    try {
      const result = await authFetch(`/${card.id}/photo`)
      setIssuedPhoto(result.photoUrl)
    } catch (err) { setError(err.message) }
  }

  async function downloadPdf(card) {
    setError('')
    try {
      const response = await fetch(
        `${API_BASE_URL}/api/admin/id-cards/${card.id}/pdf`,
        { credentials: 'include' }
      )
      if (response.status === 401) {
        navigate('/admin/login', { replace: true })
        return
      }
      if (!response.ok) {
        const result = await response.json().catch(() => ({}))
        throw new Error(result.message || 'Unable to generate the ID card PDF.')
      }
      const blob = await response.blob()
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `${card.card_number}.pdf`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 30000)
    } catch (err) {
      setError(err.message)
    }
  }

  if (loading) return <main className="id-admin-loading">Loading ID card register...</main>

  return (
    <main className="id-admin-page">
      <header className="id-admin-header">
        <div>
          <p className="id-admin-eyebrow">SKYROUTING AVIATION TRAINING SCHOOL</p>
          <h1>Digital ID Card Management</h1>
          <p>Register staff and issue student identity cards. Manage card status and QR verification.</p>
        </div>
        <button type="button" onClick={() => navigate('/admin/dashboard')}>Back to Dashboard</button>
      </header>

      {error && <p className="id-alert id-alert-error" role="alert">{error}</p>}
      {notice && <p className="id-alert id-alert-success" role="status">{notice}</p>}

      <section className="id-summary-grid">
        <article><span>Total cards</span><strong>{cards.length}</strong></article>
        <article><span>Student cards</span><strong>{cards.filter(c => c.holder_type === 'student').length}</strong></article>
        <article><span>Staff cards</span><strong>{cards.filter(c => c.holder_type === 'staff').length}</strong></article>
        <article><span>Eligible students</span><strong>{students.length}</strong></article>
      </section>

      <nav className="id-tabs" aria-label="ID card management sections">
        <button className={mode === 'students' ? 'active' : ''} onClick={() => setMode('students')}>Issue Student ID</button>
        <button className={mode === 'staff' ? 'active' : ''} onClick={() => setMode('staff')}>Register Staff ID</button>
        <button className={mode === 'register' ? 'active' : ''} onClick={() => setMode('register')}>ID Register</button>
        {demoEnabled && <button className={mode === 'demo' ? 'active' : ''} onClick={() => setMode('demo')}>Demo Test Card</button>}
      </nav>

      {mode === 'students' && <section className="id-panel">
        <h2>Issue a Student ID Card</h2>
        {demoEnabled ? (
          <p className="id-demo-warning">Official student ID issuance is disabled on this demonstration website. Use the Demo Test Card section to create a sample card.</p>
        ) : (
          <>
            <p>Only approved, paid, non-demonstration admissions with a saved passport photograph can receive an official card.</p>
            <form className="id-form" onSubmit={issueStudent}>
              <label>Approved student
                <select required value={studentId} onChange={e => setStudentId(e.target.value)}>
                  <option value="">Select an eligible student</option>
                  {students.map(s => <option key={s.id} value={s.id}>{[s.first_name, s.other_names, s.surname].filter(Boolean).join(' ')} — {s.application_number}</option>)}
                </select>
              </label>
              <label>Level
                <input value={studentLevel} onChange={e => setStudentLevel(e.target.value)} placeholder="e.g. Level 1 / Basic" required />
              </label>
              <label>Card valid until
                <input type="date" value={studentExpiry} onChange={e => setStudentExpiry(e.target.value)} required />
              </label>
              <button type="submit" disabled={saving || !students.length}>{saving ? 'Issuing...' : 'Issue Student ID'}</button>
            </form>
            {!students.length && <p className="id-muted">No eligible students are available yet. Approve a genuine paid application and ensure it has a passport photograph.</p>}
          </>
        )}
      </section>}

      {mode === 'staff' && <section className="id-panel">
        <h2>Register a Staff ID Card</h2>
        {demoEnabled ? (
          <p className="id-demo-warning">Official staff registration is disabled on this demonstration website. Use the Demo Test Card section for sample records.</p>
        ) : (
          <>
            <p>Enter the staff details exactly as approved by the school administration.</p>
            <form className="id-form" onSubmit={issueStaff}>
              <label>Full name<input required maxLength="180" value={staff.fullName} onChange={e => setStaff({ ...staff, fullName: e.target.value })} /></label>
              <label>Designation<input required maxLength="120" value={staff.designation} onChange={e => setStaff({ ...staff, designation: e.target.value })} placeholder="e.g. Training Manager" /></label>
              <label>Department<input required maxLength="120" value={staff.department} onChange={e => setStaff({ ...staff, department: e.target.value })} /></label>
              <label>Card valid until<input required type="date" value={staff.validUntil} onChange={e => setStaff({ ...staff, validUntil: e.target.value })} /></label>
              <label>Passport photograph<input key={photoInputKey} required type="file" accept="image/jpeg,image/png" onChange={e => setPhoto(e.target.files?.[0] || null)} /></label>
              <button type="submit" disabled={saving || !photo}>{saving ? 'Registering...' : 'Register Staff ID'}</button>
            </form>
          </>
        )}
      </section>}

      {mode === 'demo' && demoEnabled && <section className="id-panel id-demo-panel">
        <h2>Demonstration-only test card</h2>
        <p className="id-demo-warning">BOSS DEMO SITE ONLY. Sample cards are permanently marked DEMO, watermarked on both PDF pages and can never pass QR verification as valid identity cards.</p>
        <form className="id-form" onSubmit={issueDemoStaff}>
          <label>Test name<input required maxLength="180" value={demoStaff.fullName} onChange={e => setDemoStaff({ ...demoStaff, fullName: e.target.value })} /></label>
          <label>Test designation<input required maxLength="120" value={demoStaff.designation} onChange={e => setDemoStaff({ ...demoStaff, designation: e.target.value })} /></label>
          <label>Test department<input required maxLength="120" value={demoStaff.department} onChange={e => setDemoStaff({ ...demoStaff, department: e.target.value })} /></label>
          <label>Test card valid until<input required type="date" value={demoStaff.validUntil} onChange={e => setDemoStaff({ ...demoStaff, validUntil: e.target.value })} /></label>
          <label>Test photograph<input key={demoPhotoInputKey} required type="file" accept="image/jpeg,image/png" onChange={e => setDemoPhoto(e.target.files?.[0] || null)} /></label>
          <button type="submit" disabled={saving || !demoPhoto}>{saving ? 'Creating demo...' : 'Create DEMO test card'}</button>
        </form>
      </section>}

      {mode === 'register' && <section className="id-panel">
        <div className="id-register-heading"><div><h2>Issued ID Cards</h2><p>Expired cards remain in the register and cannot pass verification.</p></div><button onClick={refresh}>Refresh register</button></div>
        <div className="id-table-wrap"><table className="id-table">
          <thead><tr><th>Card number</th><th>Holder</th><th>Name</th><th>Valid until</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>{cards.map(card => <tr key={card.id}>
            <td>{card.card_number}{card.is_demo && <small className="id-demo-tag">DEMO</small>}</td><td>{card.holder_type}</td><td>{card.full_name}</td>
            <td>{new Date(card.valid_until).toLocaleDateString()}</td>
            <td><span className={card.status === 'active' && !card.is_expired ? 'id-status-active' : 'id-status-inactive'}>{card.status === 'revoked' ? 'Revoked' : card.is_expired ? 'Expired' : 'Active'}</span></td>
            <td>
              <button className="id-small-button" onClick={() => showCard(card)}>View</button>
              <button className="id-small-button" onClick={() => downloadPdf(card)}>PDF</button>
              {card.status === 'active' && <>
                <button className="id-small-button" onClick={() => renewCard(card)}>Renew</button>
                <button className="id-small-button" onClick={() => replaceQr(card)}>Replace QR</button>
                <button className="id-small-button danger" onClick={() => revoke(card)}>Deactivate</button>
              </>}
            </td>
          </tr>)}</tbody>
        </table></div>
        {!cards.length && <p className="id-muted">No ID cards have been issued yet.</p>}
      </section>}

      {issued && <section className="id-panel id-issued-panel">
        <div className="id-register-heading"><div><h2>{issued.is_demo ? 'Demonstration card created' : 'Card issued / selected'}</h2><p>{issued.is_demo ? 'This sample is not an official identity document.' : 'On-screen preview. Download the PDF to print the original approved card artwork.'}</p></div><button onClick={() => downloadPdf(issued)}>{issued.is_demo ? 'Download watermarked demo PDF' : 'Download official 2-page PDF'}</button></div>
        <div className="id-card-preview">
          <div className={`id-card-front${issued.is_demo ? ' id-card-demo' : ''}`}>
            <div className="id-card-brand"><strong>SKYROUTING</strong><span>AVIATION TRAINING SCHOOL LTD/GTE</span><small>TRAIN • PREPARE • TAKE OFF</small></div>
            {issued.is_demo && <strong className="id-preview-demo-warning">DEMONSTRATION ONLY — NOT VALID ID</strong>}
            <h3>{issued.holder_type === 'staff' ? 'STAFF ID CARD' : 'STUDENT ID CARD'}</h3>
            <div className="id-card-body">
              <div className="id-card-photo">{issuedPhoto ? <img src={issuedPhoto} alt="ID holder" /> : <span>PHOTO</span>}</div>
              <div className="id-card-fields"><strong>{issued.full_name}</strong><span>ID: {issued.card_number}</span>
                {issued.holder_type === 'staff' ? <><span>Designation: {issued.designation}</span><span>Department: {issued.department}</span></> : <><span>Programme: {issued.programme}</span><span>Level: {issued.level}</span></>}
                <span>Valid until: {new Date(issued.valid_until).toLocaleDateString()}</span>
              </div>
            </div>
            <div className="id-card-qr"><small>Unique verification QR is embedded in the official PDF.</small></div>
            <footer>Skyrouting Aviation House, Gate 1, Nnamdi Azikiwe International Airport, Abuja, Nigeria</footer>
          </div>
          <div className="id-card-back"><h3>SKYROUTING</h3><h4>TERMS AND CONDITIONS</h4><ol><li>This ID card is the property of SkyRouting Aviation Training School Ltd/GTE.</li><li>It must be presented on request by authorised personnel.</li><li>Loss or damage should be reported immediately to Management.</li><li>Misuse of this ID card may lead to disciplinary action.</li><li>This ID card is non-transferable.</li></ol><strong>Professionalism in Aviation Training</strong></div>
        </div>
        <p className="id-verify-link">{issued.is_demo ? 'The QR should display DEMONSTRATION - NOT OFFICIAL. Do not use this sample for identification.' : "The downloaded PDF uses the original two-sided school template and contains this card's current QR verification code."}</p>
      </section>}
    </main>
  )
}

export default AdminIdCards
