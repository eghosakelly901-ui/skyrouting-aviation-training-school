import { Link } from 'react-router'
import './Courses.css'
import courses from '../data/courses.js'

function Courses() {
  return (
    <section className="courses-section" id="courses">
      <div className="courses-heading">
        <p className="section-label">OUR TRAINING PROGRAMMES</p>

        <h2>Explore Our Aviation Training Courses</h2>

        <p>
          Discover our aviation training programmes and
          take the next step towards your aviation career.
        </p>
      </div>

      <div className="courses-grid">
        {courses.map((course, index) => (
          <Link
            to={`/courses/${course.id}`}
            className="course-card"
            key={course.id}
            aria-label={`View ${course.title} course information`}
          >
            <div className="course-image">
              <img
                src={`/images/${course.id}.jpg`}
                alt={`${course.title} aviation training`}
                loading="lazy"
              />
            </div>

            <div className="course-card-content">
              <span className="course-number">
                {String(index + 1).padStart(2, '0')}
              </span>

              <h3>{course.title}</h3>

              <span className="course-card-action">
                View Course Details →
              </span>
            </div>
          </Link>
        ))}
      </div>
    </section>
  )
}

export default Courses