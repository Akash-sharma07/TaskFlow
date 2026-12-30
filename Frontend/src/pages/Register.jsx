
import { useState } from "react";
import { useAuth } from "../context/AuthContext";
import "./Auth.css";

function Register({ onSwitchToLogin }) {

  const { register } = useAuth();

  const [formData, setFormData] = useState({
    name: "",
    email: "",
    password: "",
    password_confirmation: ""
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // Handle input changes
  const handleChange = (event) => {

    setFormData({
      ...formData,
      [event.target.name]: event.target.value
    });

  };

  // Submit registration form
  const handleSubmit = async (event) => {

    event.preventDefault();

    setLoading(true);
    setError("");
    setSuccess("");

    try {

      const response = await register(formData);

      setSuccess(
        response.message ||
        "Account created successfully! Please login."
      );

      // Clear registration form
      setFormData({
        name: "",
        email: "",
        password: "",
        password_confirmation: ""
      });

    } catch (err) {

      const validationErrors = err.response?.data?.errors;

      const firstError = validationErrors
        ? Object.values(validationErrors).flat()[0]
        : null;

      setError(
        firstError ||
        err.response?.data?.message ||
        "Registration failed. Please try again."
      );

    } finally {

      setLoading(false);

    }

  };

  return (

    <div className="auth-page">

      <div className="auth-card">

        {/* Brand */}
        <div className="auth-brand">

          <img
            src="/icon-192.png?v=taskflow-2"
            alt="TaskFlow logo"
            className="auth-logo"
          />

          <h2>TaskFlow</h2>

          <p>YOUR PERSONAL PRODUCTIVITY SPACE</p>

        </div>


        {/* Heading */}
        <div className="auth-heading">

          <h1>Create your account</h1>

          <p>
            Start organizing your tasks and stay productive.
          </p>

        </div>


        {/* Error Message */}
        {error && (

          <div className="auth-error" role="alert">
            {error}
          </div>

        )}


        {/* Success Message */}
        {success && (

          <div className="auth-success" role="status">

            <p>{success}</p>

            <button
              type="button"
              className="auth-submit"
              onClick={onSwitchToLogin}
            >
              Go to Login
            </button>

          </div>

        )}


        {/* Registration Form */}
        {!success && (

          <form onSubmit={handleSubmit}>

            <label htmlFor="name">
              Full Name
            </label>

            <input
              id="name"
              type="text"
              name="name"
              placeholder="Enter your full name"
              value={formData.name}
              onChange={handleChange}
              autoComplete="name"
              maxLength={255}
              required
            />


            <label htmlFor="email">
              Email Address
            </label>

            <input
              id="email"
              type="email"
              name="email"
              placeholder="Enter your email"
              value={formData.email}
              onChange={handleChange}
              autoComplete="email"
              required
            />


            <label htmlFor="password">
              Password
            </label>

            <input
              id="password"
              type="password"
              name="password"
              placeholder="Create a password"
              value={formData.password}
              onChange={handleChange}
              autoComplete="new-password"
              minLength={8}
              required
            />


            <label htmlFor="password_confirmation">
              Confirm Password
            </label>

            <input
              id="password_confirmation"
              type="password"
              name="password_confirmation"
              placeholder="Confirm your password"
              value={formData.password_confirmation}
              onChange={handleChange}
              autoComplete="new-password"
              minLength={8}
              required
            />


            <button
              type="submit"
              className="auth-submit"
              disabled={loading}
            >

              {loading
                ? "Creating Account..."
                : "Create Account"}

            </button>

          </form>

        )}


        {/* Footer */}
        <div className="auth-footer">

          <p>
            Already have an account?

            <button
              type="button"
              className="auth-link"
              onClick={onSwitchToLogin}
            >
              Login
            </button>
          </p>

        </div>

      </div>

    </div>

  );

}

export default Register;
