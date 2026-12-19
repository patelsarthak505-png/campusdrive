const express = require('express');
const SYSTEM_PARAMS = require('../config/systemParams');

const router = express.Router();

/**
 * GET /health
 * Mandatory evaluator check (Page 2 Deployment Rules).
 * Returns exact JSON shape: { roll_no, problem, commit }
 */
router.get('/', (req, res) => {
  const fullCommit =
    process.env.RENDER_GIT_COMMIT ||
    process.env.VERCEL_GIT_COMMIT_SHA ||
    process.env.GIT_COMMIT ||
    'local';

  res.status(200).json({
    roll_no: process.env.ROLL_NO || 'YOUR_UNIVERSITY_ROLL_NO',
    problem: SYSTEM_PARAMS.PROBLEM_NUMBER,
    commit: fullCommit.slice(0, 7),
  });
});

module.exports = router;
