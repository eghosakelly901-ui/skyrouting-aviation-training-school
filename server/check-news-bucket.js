require('dotenv').config({
  path: require('node:path').join(__dirname, '.env')
})

const { createClient } = require('@supabase/supabase-js')

async function checkBucket() {
  try {
    const supabase = createClient(
      process.env.SUPABASE_URL,
      process.env.SUPABASE_SECRET_KEY,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
          detectSessionInUrl: false,
        },
      }
    )

    const { data, error } = await supabase.storage.listBuckets()

    if (error) throw error

    const bucket = data.find(item => item.name === 'news-images')

    if (bucket) {
      console.log('news-images bucket exists.')
      console.log('Public:', bucket.public)
    } else {
      console.log('news-images bucket does not exist yet.')
    }
  } catch (error) {
    console.error('Bucket check failed:', error.message)
    process.exitCode = 1
  }
}

checkBucket()
