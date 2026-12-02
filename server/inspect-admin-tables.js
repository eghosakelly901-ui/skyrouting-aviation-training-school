require('dotenv').config({
  path: require('node:path').join(__dirname, '.env')
})

const pool = require('./db')

async function main() {
  try {
    const result = await pool.query(
      `SELECT
         table_name,
         column_name,
         data_type,
         is_nullable
       FROM information_schema.columns
       WHERE table_schema = $1
         AND table_name = ANY($2::text[])
       ORDER BY table_name, ordinal_position`,
      ['public', ['admin_users', 'admin_sessions']]
    )

    console.table(result.rows)
  } catch (error) {
    console.error('Database inspection failed:', error.message)
    process.exitCode = 1
  } finally {
    await pool.end()
  }
}

main()
