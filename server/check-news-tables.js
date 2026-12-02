require('dotenv').config({
  path: require('node:path').join(__dirname, '.env')
})

const pool = require('./db')

pool.query(
  `SELECT table_name
   FROM information_schema.tables
   WHERE table_schema = $1
     AND table_name ILIKE $2
   ORDER BY table_name`,
  ['public', '%news%']
)
  .then((result) => console.log(result.rows))
  .catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
  .finally(() => pool.end())
