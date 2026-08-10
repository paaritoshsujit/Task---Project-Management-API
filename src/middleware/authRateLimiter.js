const rateLimit = require('express-rate-limit');

// Applied to all of /auth/* as one flat limiter, matching the PRD's ask
// ("rate limiting on /auth/*") rather than tiering different limits per
// route. Keyed by IP (the default) — the standard first line of defense,
// though a distributed attacker using many IPs isn't slowed by this, and it
// could throttle a group of legitimate users behind a shared NAT/proxy IP.
const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20, // 20 requests per IP per window
  standardHeaders: true, // adds RateLimit-* headers so clients can see their remaining quota
  legacyHeaders: false, // skip the older, redundant X-RateLimit-* headers
  handler: (req, res) => {
    res.status(429).json({ error: 'Too many requests, please try again later.' });
  },
});

module.exports = authRateLimiter;
