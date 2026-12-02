import { Link, useParams } from 'react-router'
import Header from '../components/Header.jsx'
import Footer from '../components/Footer.jsx'
import courses from '../data/courses.js'
import './CourseDetails.css'

function CourseDetails() {
  const { courseId } = useParams()
  const course = courses.find((item) => item.id === courseId)

  if (!course) {
    return (
      <>
        <Header />
        <main className="course-not-found">
          <h1>Course Not Found</h1>
          <p>The course you are looking for could not be found.</p>
          <Link to="/#courses">Return to Our Courses</Link>
        </main>
        <Footer />
      </>
    )
  }

  return (
    <>
      <Header />

      <main className="course-details-page">
        <section className="course-details-hero">
          <img
            src={`/images/${course.id}.jpg`}
            alt={`${course.title} training`}
          />

          <div className="course-details-overlay">
            <p>SKYROUTING AVIATION TRAINING SCHOOL</p>
            <h1>{course.title}</h1>
            <p>{course.summary}</p>
          </div>
        </section>

        <div className="course-details-content">
          <Link to="/#courses" className="course-back-link">
            ← Back to All Courses
          </Link>

          <section className="course-information-section">
            <h2>Course Overview</h2>
            <p>{course.overview}</p>
          </section>

          <section className="course-information-section">
            <h2>What You Will Learn</h2>
            <ul>
              {course.learningAreas.map((area) => (
                <li key={area}>{area}</li>
              ))}
            </ul>
          </section>

          <section className="course-information-section">
            <h2>Who Should Attend?</h2>
            <p>{course.suitableFor}</p>
          </section>

          <section className="course-information-section">
            <h2>Potential Career Opportunities</h2>
            <ul>
              {course.careerPaths.map((career) => (
                <li key={career}>{career}</li>
              ))}
            </ul>
          </section>

          <section className="course-apply-section">
            <h2>Take the Next Step in Your Aviation Career</h2>
            <p>
              Start your journey by applying for this training programme.
            </p>
            <Link to="/admissions/apply" className="course-apply-button">
              Apply Now
            </Link>
          </section>
        </div>
      </main>

      <Footer />
    </>
  )
}

export default CourseDetails