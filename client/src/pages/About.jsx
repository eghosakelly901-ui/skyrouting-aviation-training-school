import './About.css'

function About() {
  return (
    <section className="about-section" id="about">
      <div className="about-layout">
        <div className="about-image">
          <img
            src="/images/about-airport.jpg"
            alt="Passenger aircraft at an international airport terminal"
          />
        </div>

        <div className="about-content">
          <p className="section-label">ABOUT OUR SCHOOL</p>

          <h2>
            Welcome to Skyrouting Aviation Training School
          </h2>

          <p>
            Skyrouting Aviation Training School Ltd/GTE is an
            aviation training institution located at Skyrouting
            House, Gate 1, Nnamdi Azikiwe International Airport,
            Abuja, Nigeria.
          </p>

          <p>
            Our training programmes cover different areas of
            aviation, including Flight Dispatch, Cabin Crew,
            Aviation Management, Safety Management and other
            specialised aviation courses.
          </p>

          <p className="about-tagline">
            TRAIN • PREPARE • TAKE OFF
          </p>
        </div>
      </div>
    </section>
  )
}

export default About