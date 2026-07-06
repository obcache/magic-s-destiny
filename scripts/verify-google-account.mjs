import fs from 'node:fs';
import path from 'node:path';

const outputDir = path.resolve('output', 'google-account');
const databasePath = path.join(outputDir, `google-test-${Date.now()}.sqlite`);
fs.mkdirSync(outputDir, { recursive: true });
process.env.ASTRAL_DB_PATH = databasePath;

const database = await import(`../server/database.js?google-test=${Date.now()}`);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

try {
  const nonce = database.createGoogleNonce();
  assert(database.consumeGoogleNonce(nonce), 'Fresh Google nonce was not accepted.');
  assert(!database.consumeGoogleNonce(nonce), 'Google nonce could be consumed twice.');

  const googleUserId = database.authenticateGoogleIdentity({
    subject: 'google-subject-new-pilot',
    email: 'google.pilot@example.test',
    displayName: 'Google Pilot',
  });
  const googleProfile = database.buildProfile(googleUserId);
  assert(googleProfile.user.authProviders.join(',') === 'google', 'Google-only account provider state is incorrect.');
  assert(googleProfile.user.displayName === 'Google Pilot', 'Google display name was not retained.');

  const returningUserId = database.authenticateGoogleIdentity({
    subject: 'google-subject-new-pilot',
    email: 'google.pilot@example.test',
    displayName: 'Changed Name',
  });
  assert(returningUserId === googleUserId, 'Returning Google identity did not resolve to the same account.');

  let passwordRejected = false;
  try {
    database.authenticateUser(googleProfile.user.email, 'any-password-at-all');
  } catch (error) {
    passwordRejected = error.statusCode === 401;
  }
  assert(passwordRejected, 'Google-only account unexpectedly accepted password authentication.');

  const localUserId = database.createUser({
    username: 'local_link_pilot',
    email: 'linked.pilot@example.test',
    displayName: 'Linked Pilot',
    password: 'local-passphrase-42',
  });
  const linkedUserId = database.authenticateGoogleIdentity({
    subject: 'google-subject-linked-pilot',
    email: 'linked.pilot@example.test',
    displayName: 'Linked Pilot',
    currentUserId: localUserId,
  });
  assert(linkedUserId === localUserId, 'Google identity was not linked to the authenticated local account.');
  const linkedProfile = database.buildProfile(localUserId);
  assert(
    linkedProfile.user.authProviders.includes('password') && linkedProfile.user.authProviders.includes('google'),
    'Linked account does not expose both authentication providers.',
  );

  database.createUser({
    username: 'collision_pilot',
    email: 'collision@example.test',
    displayName: 'Collision Pilot',
    password: 'collision-passphrase-42',
  });
  let collisionRejected = false;
  try {
    database.authenticateGoogleIdentity({
      subject: 'google-subject-collision',
      email: 'collision@example.test',
      displayName: 'Collision Pilot',
    });
  } catch (error) {
    collisionRejected = error.statusCode === 409;
  }
  assert(collisionRejected, 'Unattended Google/local email collision was not rejected.');

  console.log(
    JSON.stringify(
      {
        ok: true,
        googleOnlyProviders: googleProfile.user.authProviders,
        linkedProviders: linkedProfile.user.authProviders,
        nonceSingleUse: true,
        collisionRejected: true,
      },
      null,
      2,
    ),
  );
} finally {
  database.closeDatabase();
  for (const suffix of ['', '-shm', '-wal']) fs.rmSync(`${databasePath}${suffix}`, { force: true });
}
