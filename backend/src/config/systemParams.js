/**
 * CampusDrive — Central System Parameters (Problem 3, Page 1)
 *
 * All tunable hackathon parameters live in this single config file
 * so they are easy to inspect and modify live during the viva.
 */

const MB = 1024 * 1024;

const SYSTEM_PARAMS = {
  // 1. Storage quota per tenant: 15 MB
  QUOTA_PER_TENANT_MB: 15,
  QUOTA_PER_TENANT_BYTES: 15 * MB,

  // 2. Share-link expiry: 10 minutes
  SHARE_LINK_EXPIRY_MINUTES: 10,

  // 3. File versions kept per file: 3 (older versions deleted automatically)
  MAX_VERSIONS_KEPT: 3,

  // 4. Allowed file types: PDF, PNG, JPG, DOCX (anything else is rejected)
  ALLOWED_EXTENSIONS: ['.pdf', '.png', '.jpg', '.jpeg', '.docx'],
  ALLOWED_MIME_TYPES: [
    'application/pdf',
    'image/png',
    'image/jpeg',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ],
  ALLOWED_TYPES_LABEL: 'PDF, PNG, JPG, and DOCX',

  // Hackathon problem identifier for GET /health
  PROBLEM_NUMBER: 3,
};

module.exports = SYSTEM_PARAMS;
