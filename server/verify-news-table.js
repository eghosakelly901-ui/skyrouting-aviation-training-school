require('dotenv').config({
  path: require('node:path').join(__dirname, '.env')
})

const pool = require('./db')

async function verify() {
  try {
    const result = await pool.query(
      `SELECT column_name, data_type
       FROM information_schema.columns
       WHERE table_schema = $1
       AND table_name = $2
       ORDER BY ordinal_position`,
      ['public', 'news_articles']
    )

    console.table(result.rows)
    console.log('Verified columns:', result.rowCount)
  } catch (error) {
    console.error('Verification failed:', error.message)
    process.exitCode = 1
  } finally {
    await pool.end()
  }
}

verify()
