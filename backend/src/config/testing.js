/**
 * Shared admin logins from the company testing phase. Off by default now that the HRMS is in real
 * use: each person has their own login. For local testing only, set SHARED_TEST_LOGINS=true (creates
 * these accounts) and build the web app with VITE_SHOW_TEST_ACCOUNTS=true (shows them at sign-in).
 */
const SHARED_LOGINS = [
  { email: 'admin1@jattamkommerce.com', password: 'admin123', firstName: 'Admin', lastName: 'One' },
  { email: 'admin2@jattamkommerce.com', password: 'admin123', firstName: 'Admin', lastName: 'Two' }
];

const sharedLoginsEnabled = () => process.env.SHARED_TEST_LOGINS === 'true';

module.exports = { SHARED_LOGINS, sharedLoginsEnabled };
