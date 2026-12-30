function Footer() {
  return (
    <footer className="site-footer">
      <div className="footer-inner">
        <p>
          © {new Date().getFullYear()} TaskFlow.
          Your personal space for better productivity.
        </p>

        <span>Plan your day. Stay focused. Make progress.</span>
      </div>
    </footer>
  );
}

export default Footer;
