import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { likelyEmail } from '../emailTypo.ts';

describe('a mistyped e-mail address', () => {
  it('is recognised, with what was probably meant', () => {
    const cases = { 'ida@gmial.com': 'ida@gmail.com', 'ida@gmail.con': 'ida@gmail.com', 'ida@gmail.co': 'ida@gmail.com', 'Ida@Gmai.com ': 'ida@gmail.com', 'ida@gmaill.com': 'ida@gmail.com', 'ida@hotmial.com': 'ida@hotmail.com', 'ida@hotmail.ni': 'ida@hotmail.no', 'ida@iclod.com': 'ida@icloud.com', 'ida@outlok.com': 'ida@outlook.com', 'ida@gmail': 'ida@gmail.com', 'ida@onlin.no': 'ida@online.no' };
    for (const [typed, meant] of Object.entries(cases)) assert.equal(likelyEmail(typed), meant, typed);
  });
  it('is not made up: addresses at work, at school and abroad are left alone', () => {
    for (const e of ['ida@gmail.com', 'ida@hotmail.no', 'ida@mail.com', 'ida@live.se', 'ida@student.uio.no', 'ida@kommune.no', 'ida@nkx.no', 'ida@firma.no', 'ida@ntnu.no', 'ida@telenor.no', 'ida@tine.no', 'ida@live.dk', 'ida@me.no', 'ida', 'ida@', '']) assert.equal(likelyEmail(e), null, e);
  });
});
