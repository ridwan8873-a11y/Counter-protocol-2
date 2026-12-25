import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

const rulesText = fs.readFileSync('firestore.rules', 'utf8');

test('firestore.rules enforces global default deny and email-verified auth gates', () => {
  assert.match(rulesText, /match \/\{document=\*\*\} \{\s*allow read, write: if false;/);
  assert.match(rulesText, /request\.auth\.token\.email_verified == true/);
  assert.match(rulesText, /request\.resource\.data/);
});

test('firestore.rules protects private room codes, signal recipients, and host-only room updates', () => {
  assert.match(rulesText, /match \/roomCodes\/\{roomCode\}[\s\S]*?allow list: if false;/);
  assert.match(rulesText, /match \/signals\/\{signalId\}[\s\S]*?toUid == request\.auth\.uid/);
  assert.match(rulesText, /existing\(\)\.hostId == request\.auth\.uid/);
  assert.match(rulesText, /duration\.value\(10, 's'\)/);
});
