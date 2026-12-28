import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { asksForApp, inviteInApp, isInAppBrowser } from '../appFirst.ts';

const asked = { where: 'ios-web', signedIn: false, status: null, saidNo: false } as const;

describe('«Har du appen?» before an answer in the browser', () => {
  it('asks on a phone, before the first answer', () => {
    assert.equal(asksForApp(asked), true);
    assert.equal(asksForApp({ ...asked, where: 'android-web' }), true);
    // A seat made for them, or a link they have only opened, is no answer.
    for (const status of [undefined, 'invited', 'opened']) assert.equal(asksForApp({ ...asked, status }), true, String(status));
  });

  it('leaves the rest alone', () => {
    assert.equal(asksForApp({ ...asked, where: 'app' }), false);
    assert.equal(asksForApp({ ...asked, where: 'web' }), false, 'a computer has no app');
    assert.equal(asksForApp({ ...asked, signedIn: true }), false, 'the answer lands on their account already');
    assert.equal(asksForApp({ ...asked, saidNo: true }), false, 'once is enough');
    // Changing an answer: in the app it would make them two.
    for (const status of ['attending', 'declined', 'responded', 'waitlisted']) assert.equal(asksForApp({ ...asked, status }), false, status);
  });

  it('the address the widget uses too', () => {
    assert.equal(inviteInApp('abc_DEF-123'), 'nordlysplanlegger://i/abc_DEF-123');
  });

  it('knows a browser inside another app', () => {
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
    const android = 'Mozilla/5.0 (Linux; Android 15; Pixel 8';
    const chrome = 'AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36';
    assert.equal(isInAppBrowser(`${iphone} Mobile/15E148 Snapchat/13.20.0.40 (like Safari/8620.2.4, panda)`), true);
    assert.equal(isInAppBrowser(`${iphone} Mobile/15E148`), true);
    assert.equal(isInAppBrowser(`${iphone} Version/18.5 Mobile/15E148 Safari/604.1`), false);
    assert.equal(isInAppBrowser(`${iphone} CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1`), false);
    assert.equal(isInAppBrowser(`${android} Build/AP4A; wv) ${chrome}`), true);
    assert.equal(isInAppBrowser(`${android}) ${chrome}`), false);
  });
});
