require('dotenv').config({
  path: require('node:path').join(__dirname, '.env')
})

const fs = require('node:fs')
const path = require('node:path')
const pool = require('./db')

async function main() {
  try {
    const migrationPath = path.join(
      __dirname,
      'migrations',
      '011_news_articles.sql'
    )

    const sql = fs.readFileSync(migrationPath, 'utf8')

    await pool.query(sql)

    console.log('Migration 011 applied successfully.')
  } catch (error) {
    console.error('Migration 011 failed:', error.message)
    process.exitCode = 1
  } finally {
    await pool.end()
  }
}

main()
