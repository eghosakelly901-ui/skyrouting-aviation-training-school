const express = require('express')
const { createHash } = require('node:crypto')
const pool = require('../db')

const router = express.Router()

// Public verification returns only the details printed on the ID card.
// It deliberately excludes contact details, dates of birth, addresses,
// photographs, application data and internal database identifiers.
router.get('/verify/:token', async (req, res) => {
  res.set('Cache-Control', 'no-store, max-age=0')
  const token = typeof req.params.token === 'string'
    ? req.params.token
    : ''

  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) {
    return res.status(400).json({
      message: 'This verification code is not valid.',
    })
  }

  const tokenHash = createHash('sha256')
    .update(token)
    .digest('hex')

  try {
    const result = await pool.query(
      `SELECT
          holder_type,
          card_number,
          full_name,
          programme,
          level,
          designation,
          department,
          valid_until,
          status,
          is_demo,
          issued_at,
          (valid_until < CURRENT_DATE) AS is_expired
       FROM public.id_card_records
       WHERE verification_token_hash = $1
       LIMIT 1`,
      [tokenHash]
    )

    if (result.rows.length === 0) {
      return res.status(404).json({
        message: 'This ID card could not be verified. The code may be incorrect or the card may have been replaced.',
      })
    }

    const card = result.rows[0]
    let statusLabel = 'VALID'
    let isValid = true

    if (card.is_demo) {
      statusLabel = 'DEMONSTRATION - NOT OFFICIAL'
      isValid = false
    } else if (card.status === 'revoked') {
      statusLabel = 'REVOKED'
      isValid = false
    } else if (card.is_expired) {
      statusLabel = 'EXPIRED'
      isValid = false
    }

    return res.json({
      verified: true,
      isValid,
      status: statusLabel,
      card: {
        type: card.holder_type,
        number: card.card_number,
        name: card.full_name,
        programme: card.programme,
        level: card.level,
        designation: card.designation,
        department: card.department,
        validUntil: card.valid_until,
        issuedAt: card.issued_at,
      },
    })
  } catch (error) {
    console.error('Public ID verification error:', error.message)

    return res.status(503).json({
      message: 'ID verification is temporarily unavailable. Please try again later.',
    })
  }
})

module.exports = router
