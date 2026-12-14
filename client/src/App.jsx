import { useEffect } from 'react'
import { Routes, Route, Navigate, useLocation } from 'react-router'

import Header from './components/Header.jsx'
import Home from './pages/Home.jsx'
import Courses from './components/Courses.jsx'
import CourseDetails from './pages/CourseDetails.jsx'
import About from './pages/About.jsx'
import Admissions from './pages/Admissions.jsx'
import PaidAdmission from './pages/PaidAdmission.jsx'
import Contact from './pages/Contact.jsx'
import Footer from './components/Footer.jsx'
import News from './pages/News.jsx'
import ApplicationForm from './components/ApplicationForm.jsx'

import AdminLogin from './admin/AdminLogin.jsx'
import AdminDashboard from './admin/AdminDashboard.jsx'
import AdminIdCards from './admin/AdminIdCards.jsx'
import VerifyId from './pages/VerifyId.jsx'

function PublicWebsite() {
  return (
    <>
      <Header />
      <Home />
      <About />
      <Courses />
      <News />
      <Admissions />
      <ApplicationForm />
      <Contact />
      <Footer />
    </>
  )
}

function App() {
  const location = useLocation()

  useEffect(() => {
    if (!location.hash) return

    const sectionId = decodeURIComponent(location.hash.slice(1))
    const section = document.getElementById(sectionId)

    if (section) {
      section.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      })
    }
  }, [location.pathname, location.hash])

  return (
    <Routes>
      <Route
        path="/"
        element={<PublicWebsite />}
      />

      <Route
        path="/admin/login"
        element={<AdminLogin />}
      />
<Route
  path="/admissions/apply"
  element={<PaidAdmission />}
/>
<Route
  path="/courses/:courseId"
  element={<CourseDetails />}
/>

      <Route
        path="/admin/id-cards"
        element={<AdminIdCards />}
      />

      <Route
        path="/verify-id/:token"
        element={<VerifyId />}
      />

      <Route
        path="/admin/dashboard"
        element={<AdminDashboard />}
      />

      <Route
        path="*"
        element={<Navigate to="/" replace />}
      />
    </Routes>
  )
}

export default App