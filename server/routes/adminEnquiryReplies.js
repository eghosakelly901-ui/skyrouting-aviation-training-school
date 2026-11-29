const express = require('express')
const { randomUUID } = require('node:crypto')

const pool = require('../db')
const { requireAdmin } = require('../auth')

const router = express.Router()

const MAX_SUBJECT_LENGTH = 255
const MAX_MESSAGE_LENGTH = 8000
const DEFAULT_SENDER_EMAIL = 'admissions.sats@skyrouting.com'

function getValidId(value) {
  const id = Number(value)

  return Number.isSafeInteger(id) && id > 0
    ? id
    : null
}

function getGraphConfiguration() {
  const tenantId = process.env.MICROSOFT_TENANT_ID?.trim()
  const clientId = process.env.MICROSOFT_CLIENT_ID?.trim()
  const clientSecret = process.env.MICROSOFT_CLIENT_SECRET?.trim()
  const senderEmail =
    process.env.MICROSOFT_SENDER_EMAIL?.trim() ||
    DEFAULT_SENDER_EMAIL

  if (!tenantId || !clientId || !clientSecret) {
    return null
  }

  return {
    tenantId,
    clientId,
    clientSecret,
    senderEmail,
  }
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (character) => {
    const replacements = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }

    return replacements[character]
  })
}

async function getMicrosoftGraphAccessToken(configuration) {
  const tokenUrl =
    `https://login.microsoftonline.com/` +
    `${encodeURIComponent(configuration.tenantId)}/oauth2/v2.0/token`

  let response

  try {
    response = await fetch(tokenUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_id: configuration.clientId,
        client_secret: configuration.clientSecret,
        scope: 'https://graph.microsoft.com/.default',
        grant_type: 'client_credentials',
      }),
    })
  } catch {
    const error = new Error(
      'Unable to connect to Microsoft authentication.'
    )
    error.statusCode = 502
    throw error
  }

  const result = await response.json().catch(() => ({}))

  if (!response.ok || !result.access_token) {
    const error = new Error(
      `Microsoft authentication failed (HTTP ${response.status}).`
    )
    error.statusCode = 502
    throw error
  }

  return result.access_token
}

function buildEmailHtml(message) {
  const paragraphs = escapeHtml(message)
    .split(/\r?\n/)
    .map((line) => line || '&nbsp;')
    .join('<br>')

  return `
    <div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.7;color:#26384c;">
      <div>${paragraphs}</div>
      <br>
      <p>
        Admissions Office<br>
        <strong>Skyrouting Aviation Training School Ltd/GTE</strong><br>
        TRAIN - PREPARE - TAKE OFF
      </p>
    </div>
  `
}

async function sendMicrosoftGraphEmail(
  configuration,
  accessToken,
  recipientEmail,
  subject,
  message
) {
  const clientRequestId = randomUUID()

  const endpoint =
    'https://graph.microsoft.com/v1.0/users/' +
    `${encodeURIComponent(configuration.senderEmail)}/sendMail`

  let response

  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'client-request-id': clientRequestId,
        'return-client-request-id': 'true',
      },
      body: JSON.stringify({
        message: {
          subject,
          body: {
            contentType: 'HTML',
            content: buildEmailHtml(message),
          },
          toRecipients: [
            {
              emailAddress: {
                address: recipientEmail,
              },
            },
          ],
        },
        saveToSentItems: true,
      }),
    })
  } catch {
    const error = new Error(
      'The connection to Microsoft Graph was interrupted. Email acceptance is uncertain.'
    )
    error.statusCode = 502
    error.deliveryOutcomeUnknown = true
    throw error
  }

  if (response.status !== 202) {
    const outcomeUnknown =
      response.status === 408 || response.status >= 500

    const error = new Error(
      outcomeUnknown
        ? `Microsoft Graph returned HTTP ${response.status}. Email acceptance is uncertain.`
        : `Microsoft Graph rejected the email request (HTTP ${response.status}).`
    )

    error.statusCode = 502
    error.deliveryOutcomeUnknown = outcomeUnknown
    throw error
  }

  return (
    response.headers.get('request-id') ||
    response.headers.get('client-request-id') ||
    clientRequestId
  )
}


// 1. Retrieve replies belonging to an admission enquiry.
router.get('/:enquiryId/replies', requireAdmin, async (req, res) => {
  const enquiryId = getValidId(req.params.enquiryId)

  if (!enquiryId) {
    return res.status(400).json({
      message: 'Invalid admission enquiry reference.',
    })
  }

  try {
    const enquiryResult = await pool.query(
      `SELECT id
       FROM public.admission_enquiries
       WHERE id = $1`,
      [enquiryId]
    )

    if (enquiryResult.rows.length === 0) {
      return res.status(404).json({
        message: 'Admission enquiry not found.',
      })
    }

    const result = await pool.query(
      `SELECT
          id,
          enquiry_id,
          admin_email,
          recipient_email,
          subject,
          message,
          delivery_status,
          provider,
          provider_request_id,
          attempt_count,
          error_message,
          created_at,
          accepted_at,
          updated_at
       FROM public.admission_enquiry_replies
       WHERE enquiry_id = $1
       ORDER BY created_at DESC, id DESC
       LIMIT 100`,
      [enquiryId]
    )

    return res.status(200).json({
      message: 'Enquiry reply history retrieved successfully.',
      data: result.rows,
    })
  } catch (error) {
    console.error('Enquiry reply history error:', error.message)

    return res.status(500).json({
      message: 'Unable to retrieve enquiry reply history.',
    })
  }
})


// 2. Save an administrator reply draft.
// Saving a draft does not send an email.
router.post('/:enquiryId/replies', requireAdmin, async (req, res) => {
  const enquiryId = getValidId(req.params.enquiryId)

  const subject =
    typeof req.body?.subject === 'string'
      ? req.body.subject.trim()
      : ''

  const message =
    typeof req.body?.message === 'string'
      ? req.body.message.trim()
      : ''

  if (!enquiryId) {
    return res.status(400).json({
      message: 'Invalid admission enquiry reference.',
    })
  }

  if (
    !subject ||
    subject.length > MAX_SUBJECT_LENGTH
  ) {
    return res.status(400).json({
      message: 'Please provide a valid email subject.',
    })
  }

  if (
    !message ||
    message.length > MAX_MESSAGE_LENGTH
  ) {
    return res.status(400).json({
      message: 'Please provide a valid reply message.',
    })
  }

  try {
    const enquiryResult = await pool.query(
      `SELECT id, email
       FROM public.admission_enquiries
       WHERE id = $1`,
      [enquiryId]
    )

    const enquiry = enquiryResult.rows[0]

    if (!enquiry) {
      return res.status(404).json({
        message: 'Admission enquiry not found.',
      })
    }

    const result = await pool.query(
      `INSERT INTO public.admission_enquiry_replies (
          enquiry_id,
          admin_id,
          admin_email,
          recipient_email,
          subject,
          message,
          delivery_status,
          provider
       )
       VALUES ($1, $2, $3, $4, $5, $6, 'pending', 'microsoft_graph')
       RETURNING
          id,
          enquiry_id,
          admin_email,
          recipient_email,
          subject,
          message,
          delivery_status,
          provider,
          attempt_count,
          created_at,
          updated_at`,
      [
        enquiryId,
        req.admin.id,
        req.admin.email,
        enquiry.email,
        subject,
        message,
      ]
    )

    return res.status(201).json({
      message: 'Reply draft saved successfully. No email has been sent.',
      data: result.rows[0],
    })
  } catch (error) {
    console.error('Enquiry reply draft error:', error.message)

    return res.status(500).json({
      message: 'Unable to save the enquiry reply draft.',
    })
  }
})


// 3. Send a saved reply through Microsoft Graph.
router.post(
  '/:enquiryId/replies/:replyId/send',
  requireAdmin,
  async (req, res) => {
    const enquiryId = getValidId(req.params.enquiryId)
    const replyId = getValidId(req.params.replyId)

    if (!enquiryId || !replyId) {
      return res.status(400).json({
        message: 'Invalid enquiry or reply reference.',
      })
    }

    try {
      const currentResult = await pool.query(
        `SELECT id, delivery_status
         FROM public.admission_enquiry_replies
         WHERE id = $1 AND enquiry_id = $2`,
        [replyId, enquiryId]
      )

      const currentReply = currentResult.rows[0]

      if (!currentReply) {
        return res.status(404).json({
          message: 'Enquiry reply not found.',
        })
      }

      const currentStatus = currentReply.delivery_status

      if (currentStatus === 'accepted') {
        return res.status(409).json({
          message: 'This email has already been accepted by Microsoft Graph.',
          deliveryStatus: currentStatus,
        })
      }

      if (currentStatus === 'sending' || currentStatus === 'unknown') {
        return res.status(409).json({
          message:
            'The previous send outcome is not confirmed. Check the sender account Sent Items before considering another send.',
          deliveryStatus: currentStatus,
        })
      }

      if (!['pending', 'failed'].includes(currentStatus)) {
        return res.status(409).json({
          message: 'This reply is not available for sending.',
          deliveryStatus: currentStatus,
        })
      }

      const configuration = getGraphConfiguration()

      if (!configuration) {
        return res.status(503).json({
          message:
            'Microsoft Graph email service is not configured. ' +
            'Your reply remains saved and has not been sent.',
          deliveryStatus: currentStatus,
        })
      }

      let accessToken

      try {
        accessToken =
          await getMicrosoftGraphAccessToken(configuration)
      } catch (error) {
        console.error(
          'Microsoft Graph authentication error:',
          error.message
        )

        return res.status(503).json({
          message:
            'Microsoft email authentication is unavailable. ' +
            'Your reply remains saved and has not been sent.',
          deliveryStatus: currentStatus,
        })
      }

      // Claim the draft before contacting Microsoft Graph.
      // This atomic update prevents two administrators sending it together.
      const claimResult = await pool.query(
        `UPDATE public.admission_enquiry_replies
         SET
            delivery_status = 'sending',
            attempt_count = attempt_count + 1,
            error_message = NULL,
            updated_at = NOW()
         WHERE id = $1
           AND enquiry_id = $2
           AND delivery_status IN ('pending', 'failed')
         RETURNING
            id,
            recipient_email,
            subject,
            message,
            attempt_count`,
        [replyId, enquiryId]
      )

      const reply = claimResult.rows[0]

      if (!reply) {
        const latestResult = await pool.query(
          `SELECT delivery_status
           FROM public.admission_enquiry_replies
           WHERE id = $1 AND enquiry_id = $2`,
          [replyId, enquiryId]
        )

        const latestReply = latestResult.rows[0]

        if (!latestReply) {
          return res.status(404).json({
            message: 'Enquiry reply not found.',
          })
        }

        return res.status(409).json({
          message:
            'The reply could not be claimed for sending. Refresh and review its current status.',
          deliveryStatus: latestReply.delivery_status,
        })
      }

      let providerRequestId

      try {
        providerRequestId = await sendMicrosoftGraphEmail(
          configuration,
          accessToken,
          reply.recipient_email,
          reply.subject,
          reply.message
        )
      } catch (sendError) {
        const deliveryStatus =
          sendError.deliveryOutcomeUnknown ? 'unknown' : 'failed'

        const errorMessage = String(
          sendError.message || 'Email sending failed.'
        ).slice(0, 1000)

        try {
          const failureResult = await pool.query(
            `UPDATE public.admission_enquiry_replies
             SET
                delivery_status = $1,
                error_message = $2,
                updated_at = NOW()
             WHERE id = $3
               AND enquiry_id = $4
               AND delivery_status = 'sending'
             RETURNING id`,
            [deliveryStatus, errorMessage, replyId, enquiryId]
          )

          if (failureResult.rowCount !== 1) {
            return res.status(502).json({
              message:
                'The email outcome could not be recorded. The reply must not be retried until its status is checked.',
              deliveryStatus: 'sending',
            })
          }
        } catch (updateError) {
          console.error(
            'Unable to record email failure status:',
            updateError.message
          )

          return res.status(502).json({
            message:
              'The email outcome could not be recorded. The reply remains marked as sending. Check Sent Items before considering another send.',
            deliveryStatus: 'sending',
          })
        }

        if (deliveryStatus === 'unknown') {
          return res.status(502).json({
            message:
              'The email send outcome is uncertain. Check the sender account Sent Items before considering another send.',
            deliveryStatus: 'unknown',
          })
        }

        return res.status(502).json({
          message:
            'Microsoft Graph rejected the email request. The draft is retained and may be retried.',
          deliveryStatus: 'failed',
        })
      }

      // Microsoft Graph returned HTTP 202.
      try {
        const acceptedResult = await pool.query(
          `UPDATE public.admission_enquiry_replies
           SET
              delivery_status = 'accepted',
              provider_request_id = $1,
              accepted_at = NOW(),
              error_message = NULL,
              updated_at = NOW()
           WHERE id = $2
             AND enquiry_id = $3
             AND delivery_status = 'sending'
           RETURNING
              id,
              delivery_status,
              attempt_count,
              provider_request_id,
              accepted_at`,
          [providerRequestId, replyId, enquiryId]
        )

        if (!acceptedResult.rows[0]) {
          return res.status(502).json({
            message:
              'Microsoft Graph accepted the email, but the reply status could not be confirmed. Do not retry. Check the sender account Sent Items.',
            deliveryStatus: 'unknown',
          })
        }

        return res.status(200).json({
          message:
            'Microsoft Graph accepted the email. Final delivery has not yet been confirmed.',
          data: acceptedResult.rows[0],
        })
      } catch (updateError) {
        console.error(
          'Unable to record Microsoft Graph acceptance:',
          updateError.message
        )

        // Make a best-effort attempt to preserve the uncertain outcome.
        await pool.query(
          `UPDATE public.admission_enquiry_replies
           SET
              delivery_status = 'unknown',
              error_message = $1,
              updated_at = NOW()
           WHERE id = $2
             AND enquiry_id = $3
             AND delivery_status = 'sending'`,
          [
            'Microsoft Graph accepted the request, but the database could not confirm the acceptance.',
            replyId,
            enquiryId,
          ]
        ).catch((error) => {
          console.error(
            'Unable to mark email outcome as unknown:',
            error.message
          )
        })

        return res.status(502).json({
          message:
            'Microsoft Graph accepted the email, but its status could not be saved. Do not retry. Check the sender account Sent Items.',
          deliveryStatus: 'unknown',
        })
      }
    } catch (error) {
      console.error('Enquiry reply sending error:', error.message)

      return res.status(500).json({
        message: 'Unable to complete the enquiry email operation.',
      })
    }
  }
)

module.exports = router