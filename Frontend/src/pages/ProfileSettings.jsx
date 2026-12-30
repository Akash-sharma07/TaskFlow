import { useEffect, useRef, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";

const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_PROFILE_IMAGE_BYTES = 2 * 1024 * 1024;

function ProfileSettings() {
  const {
    user,
    uploadProfileImage,
    deleteProfileImage,
    updateProfile,
    changePassword,
  } = useAuth();
  const { theme, resolvedTheme, setTheme } = useTheme();

  const fileInputRef = useRef(null);
  const [name, setName] = useState(user?.name || "");
  const [email, setEmail] = useState(user?.email || "");
  const [passwordData, setPasswordData] = useState({
    current_password: "",
    new_password: "",
    new_password_confirmation: "",
  });
  const [uploading, setUploading] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    setName(user?.name || "");
    setEmail(user?.email || "");
  }, [user]);

  const getError = (err, fallback) => {
    const validationErrors = err.response?.data?.errors;
    return (
      (validationErrors && Object.values(validationErrors).flat()[0]) ||
      err.response?.data?.message ||
      fallback
    );
  };

  const handleImageChange = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setError("");
    setNotice("");

    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      setError("Please select a valid JPEG, PNG, or WebP image.");
      event.target.value = "";
      return;
    }

    if (file.size > MAX_PROFILE_IMAGE_BYTES) {
      setError("Profile picture must be 2 MB or smaller.");
      event.target.value = "";
      return;
    }

    setUploading(true);

    try {
      await uploadProfileImage(file);
      setNotice("Profile picture updated successfully.");
    } catch (err) {
      setError(getError(err, "Image upload failed."));
    } finally {
      setUploading(false);
      event.target.value = "";
    }
  };

  const handleDeleteImage = async () => {
    if (uploading) return;
    const confirmed = window.confirm("Remove your profile picture?");
    if (!confirmed) return;

    setError("");
    setNotice("");
    setUploading(true);

    try {
      await deleteProfileImage();
      setNotice("Profile picture removed.");
    } catch (err) {
      setError(getError(err, "Could not remove profile picture."));
    } finally {
      setUploading(false);
    }
  };

  const handleUpdateProfile = async (event) => {
    event.preventDefault();
    setError("");
    setNotice("");

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    if (!trimmedName) {
      setError("Name cannot be empty.");
      return;
    }

    setSavingProfile(true);

    try {
      await updateProfile({ name: trimmedName, email: trimmedEmail });
      setNotice("Profile updated successfully.");
    } catch (err) {
      setError(getError(err, "Profile update failed."));
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (event) => {
    event.preventDefault();
    setError("");
    setNotice("");

    if (passwordData.new_password !== passwordData.new_password_confirmation) {
      setError("New password and confirmation do not match.");
      return;
    }

    setSavingPassword(true);

    try {
      await changePassword(passwordData);
      setPasswordData({
        current_password: "",
        new_password: "",
        new_password_confirmation: "",
      });
      setNotice("Password changed successfully. Other sessions have been logged out.");
    } catch (err) {
      setError(getError(err, "Password change failed."));
    } finally {
      setSavingPassword(false);
    }
  };

  const initials = user?.name?.trim()?.charAt(0)?.toUpperCase() || "U";

  return (
    <main className="page-container settings-page">
      <div className="page-title-block">
        <p className="eyebrow">ACCOUNT</p>
        <h1>Profile &amp; Settings</h1>
        <p>Manage your personal information, profile picture, and password.</p>
      </div>

      {error && (
        <div className="notification error-message" role="alert">
          {error}
          <button type="button" onClick={() => setError("")} aria-label="Dismiss error">
            ×
          </button>
        </div>
      )}
      {notice && (
        <div className="notification success-message" role="status">
          {notice}
          <button type="button" onClick={() => setNotice("")} aria-label="Dismiss message">
            ×
          </button>
        </div>
      )}

      <section className="settings-card">
        <div className="settings-card-heading">
          <div>
            <h2>Appearance</h2>
            <p>Choose Light, Dark, or follow your operating system setting.</p>
          </div>
        </div>

        <div className="theme-dropdown-row">
          <div className="settings-form-field">
            <label htmlFor="settings-theme-select" className="theme-select-label">
              Theme Preference
            </label>
            <select
              id="settings-theme-select"
              className="theme-select"
              value={theme}
              onChange={(event) => setTheme(event.target.value)}
            >
              <option value="light">Light Mode</option>
              <option value="dark">Dark Mode</option>
              <option value="system">System Default</option>
            </select>
          </div>
          <span className="theme-current-status">
            Active: {resolvedTheme === "dark" ? "Dark" : "Light"}
          </span>
        </div>
      </section>




      <section className="settings-card profile-photo-card">
        <div className="settings-card-heading">
          <div>
            <h2>Profile picture</h2>
            <p>Choose an image that helps you identify your account.</p>
          </div>
        </div>

        <div className="settings-photo-row">
          <div className="settings-avatar">
            {user?.profile_image_url ? (
              <img src={user.profile_image_url} alt="Profile" />
            ) : (
              <span>{initials}</span>
            )}
          </div>
          <div className="settings-photo-actions">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleImageChange}
              hidden
            />
            <button
              type="button"
              className="primary-button settings-action-button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
            >
              {uploading ? "Uploading..." : user?.profile_image_url ? "Change picture" : "Upload picture"}
            </button>
            {user?.profile_image_url && (
              <button
                type="button"
                className="settings-secondary-button settings-danger-button"
                onClick={handleDeleteImage}
                disabled={uploading}
              >
                Remove picture
              </button>
            )}
            <small>JPEG, PNG or WebP. Maximum size: 2 MB.</small>
          </div>
        </div>
      </section>

      <section className="settings-card">
        <div className="settings-card-heading">
          <div>
            <h2>Personal information</h2>
            <p>Update the name and email address associated with your account.</p>
          </div>
        </div>

        <form className="settings-form" onSubmit={handleUpdateProfile}>
          <div className="settings-form-field">
            <label htmlFor="settings-name">Name</label>
            <input
              id="settings-name"
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={255}
              required
            />
          </div>
          <div className="settings-form-field">
            <label htmlFor="settings-email">Email address</label>
            <input
              id="settings-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              maxLength={255}
              required
            />
          </div>
          <button type="submit" className="primary-button settings-action-button" disabled={savingProfile}>
            {savingProfile ? "Saving..." : "Save profile changes"}
          </button>
        </form>
      </section>

      <section id="settings-account-security" className="settings-card">
        <div className="settings-card-heading">
          <div>
            <h2>Change password</h2>
            <p>Use a strong password that you do not use on other websites.</p>
          </div>
        </div>

        <form className="settings-form" onSubmit={handleChangePassword}>
          <div className="settings-form-field">
            <label htmlFor="settings-current-password">Current password</label>
            <input
              id="settings-current-password"
              type="password"
              autoComplete="current-password"
              value={passwordData.current_password}
              onChange={(event) => setPasswordData({ ...passwordData, current_password: event.target.value })}
              required
            />
          </div>
          <div className="settings-form-field">
            <label htmlFor="settings-new-password">New password</label>
            <input
              id="settings-new-password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              value={passwordData.new_password}
              onChange={(event) => setPasswordData({ ...passwordData, new_password: event.target.value })}
              required
            />
          </div>
          <div className="settings-form-field">
            <label htmlFor="settings-confirm-password">Confirm new password</label>
            <input
              id="settings-confirm-password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              value={passwordData.new_password_confirmation}
              onChange={(event) => setPasswordData({ ...passwordData, new_password_confirmation: event.target.value })}
              required
            />
          </div>
          <button type="submit" className="primary-button settings-action-button" disabled={savingPassword}>
            {savingPassword ? "Updating..." : "Update password"}
          </button>
        </form>
      </section>
    </main>
  );
}

export default ProfileSettings;
