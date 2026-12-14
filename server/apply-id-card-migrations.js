const path = require('node:path')
require('dotenv').config({ path: path.join(__dirname, '.env') })

const fs = require('node:fs')
const pool = require('./db')

const migrations = [
  '012_id_card_management.sql',
  '013_id_card_token_version.sql',
]

async function main() {
  try {
    for (const filename of migrations) {
      const fullPath = path.join(__dirname, 'migrations', filename)
      const sql = fs.readFileSync(fullPath, 'utf8')
      await pool.query(sql)
      process.stdout.write(`Applied ${filename}\n`)
    }
    process.stdout.write('Skyrouting ID card database migrations completed.\n')
  } catch (error) {
    process.stderr.write(`ID card migration failed: ${error.message}\n`)
    process.exitCode = 1
  } finally {
    await pool.end()
  }
}

main()
