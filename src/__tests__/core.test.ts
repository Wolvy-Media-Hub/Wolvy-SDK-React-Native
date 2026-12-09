// node --test (Node 22.6+ runs TypeScript by stripping types). Pure logic only: no React Native.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  answerTokenRequest,
  argbColor,
  checkMaxHeight,
  checkVideo,
  checkVideoId,
  decodeBase64,
  DownloadTokenProviders,
  errorMessage,
  parseDownload,
  parseDownloadEvent,
  parseDownloads,
  parseEvent,
  parseVideoInfo,
  tokenAnswer,
  toWolvyError,
  videoFromEmbedUrl,
  VIEW_MOUNTED_EVENT,
  ViewGate,
  WolvyError,
  WOLVY_DOWNLOAD_STATES,
  WOLVY_ERROR_CODES,
  WOLVY_PLAYBACK_RATES,
} from '../core.ts';

test('reads the embed_url that the API returns', () => {
  const v = videoFromEmbedUrl(
    'https://embed.wolvy.stream/a1b2c3d4e5f60718293a/NDI=?vt=eyJ2aWQiOiJ1In0.sig%2B'
  );
  assert.equal(v.videoId, 'a1b2c3d4e5f60718293a');
  assert.equal(v.accountId, 42);
  assert.equal(v.viewerToken, 'eyJ2aWQiOiJ1In0.sig+');
  assert.equal(
    videoFromEmbedUrl('https://embed.wolvy.stream/v1/NDI?vt=x').accountId,
    42
  ); // unpadded
  assert.equal(
    videoFromEmbedUrl('https://embed.wolvy.stream/v1/NDI%3D?a=1&vt=x')
      .accountId,
    42
  );
});

test('keeps the token provider', () => {
  const provider = async () => 'fresh';
  assert.equal(
    videoFromEmbedUrl('https://embed.wolvy.stream/v1/NDI=?vt=x', provider)
      .tokenProvider,
    provider
  );
});

test('refuses URLs without the three values', () => {
  for (const url of [
    'https://embed.wolvy.stream/v1/NDI=',
    'https://embed.wolvy.stream/v1?vt=x',
    'https://embed.wolvy.stream/v1/bm90IGEgbnVtYmVy?vt=x',
    'not a url',
    // Broken %-escapes: a WolvyError too, never a URIError.
    'https://embed.wolvy.stream/v1/NDI=?vt=%E0%A4%A',
    'https://embed.wolvy.stream/v%zz/NDI=?vt=x',
    'https://embed.wolvy.stream/v1/NDI%=?vt=x',
  ]) {
    assert.throws(
      () => videoFromEmbedUrl(url),
      (e: unknown) => e instanceof WolvyError && e.code === 'invalid_argument',
      url
    );
  }
  assert.throws(() =>
    checkVideo({ videoId: 'bad id!', accountId: 1, viewerToken: 't' })
  );
  assert.throws(() =>
    checkVideo({ videoId: 'v', accountId: 1.5, viewerToken: 't' })
  );
  assert.throws(() =>
    checkVideo({ videoId: 'v', accountId: 1, viewerToken: ' ' })
  );
});

test('refuses account ids past the safe integers', () => {
  const invalid = (e: unknown) =>
    e instanceof WolvyError && e.code === 'invalid_argument';
  for (const accountId of [1e19, 2 ** 63, Number.MAX_SAFE_INTEGER + 1, NaN]) {
    assert.throws(
      () => checkVideo({ videoId: 'v', accountId, viewerToken: 't' }),
      invalid,
      String(accountId)
    );
  }
  assert.equal(
    checkVideo({
      videoId: 'v',
      accountId: Number.MAX_SAFE_INTEGER,
      viewerToken: 't',
    }).accountId,
    Number.MAX_SAFE_INTEGER
  );
  // base64 of "10000000000000000000" (1e19) and of "1e19"
  for (const account of ['MTAwMDAwMDAwMDAwMDAwMDAwMDA=', 'MWUxOQ==']) {
    assert.throws(
      () => videoFromEmbedUrl(`https://embed.wolvy.stream/v1/${account}?vt=x`),
      invalid,
      account
    );
  }
});

test('a player token request answers only for the loaded video', async () => {
  const asked: string[] = [];
  const video = (videoId: string) => ({
    videoId,
    accountId: 42,
    viewerToken: 'old',
    tokenProvider: async (v: { videoId: string }) => {
      asked.push(v.videoId);
      return `token-of-${v.videoId}`;
    },
  });
  const ref: { current: ReturnType<typeof video> | undefined } = {
    current: video('second'),
  };
  // A request for the video load() replaced: an error, never the new video's token.
  assert.deepEqual(await answerTokenRequest('first', ref), {
    token: '',
    error: 'The video changed.',
  });
  assert.deepEqual(asked, []);
  assert.deepEqual(await answerTokenRequest('second', ref), {
    token: 'token-of-second',
    error: '',
  });
  assert.equal(ref.current?.viewerToken, 'old'); // the fresh token is not kept here
  assert.deepEqual(await answerTokenRequest('x', { current: undefined }), {
    token: '',
    error: 'No token provider.',
  });
});

test('a fresh token goes to the native side only, never into the loaded video', async () => {
  let release: (token: string) => void = () => {};
  const first = {
    videoId: 'first',
    accountId: 42,
    viewerToken: 'old',
    tokenProvider: () =>
      new Promise<string>((resolve) => {
        release = resolve;
      }),
  };
  const second = { videoId: 'second', accountId: 42, viewerToken: 'tok' };
  const ref: { current: typeof first | typeof second | undefined } = {
    current: first,
  };
  const answer = answerTokenRequest('first', ref);
  ref.current = second; // load() switched while the provider was busy
  release('token-of-first');
  assert.deepEqual(await answer, { token: 'token-of-first', error: '' });
  assert.equal(ref.current, second);
  // The same video still loaded: the fresh token is not kept in JavaScript.
  ref.current = first;
  const again = answerTokenRequest('first', ref);
  release('newer');
  assert.deepEqual(await again, { token: 'newer', error: '' });
  assert.equal(ref.current, first);
  assert.equal(ref.current.viewerToken, 'old');
});

test('only a string token reaches the native side', async () => {
  assert.deepEqual(tokenAnswer('t'), { token: 't', error: '' });
  for (const none of [null, undefined, '']) {
    assert.deepEqual(tokenAnswer(none), { token: '', error: '' });
  }
  for (const bad of [{ token: 't' }, 42, true, ['t']]) {
    const a = tokenAnswer(bad);
    assert.equal(a.token, '');
    assert.notEqual(a.error, '', String(bad));
  }
  const video = (tokenProvider: () => Promise<unknown>) => ({
    current: {
      videoId: 'v',
      accountId: 42,
      viewerToken: 'old',
      tokenProvider: tokenProvider as () => Promise<string>,
    },
  });
  const objectAnswer = await answerTokenRequest(
    'v',
    video(async () => ({ token: 'x' }))
  );
  assert.equal(objectAnswer.token, '');
  assert.match(objectAnswer.error, /object, not a string/);
  // A provider that is not a function, or that throws something odd: an error, never a crash.
  assert.deepEqual(
    await answerTokenRequest('v', {
      current: {
        videoId: 'v',
        accountId: 42,
        viewerToken: 'old',
        tokenProvider: 'nope' as unknown as () => Promise<string>,
      },
    }),
    { token: '', error: 'No token provider.' }
  );
  assert.deepEqual(
    await answerTokenRequest(
      'v',
      video(async () => {
        throw new Error('');
      })
    ),
    { token: '', error: 'The token provider failed.' }
  );
  assert.equal(errorMessage('plain text'), 'plain text');
  assert.equal(errorMessage(undefined), 'The token provider failed.');
});

test('values of the wrong type are refused before they reach the native side', () => {
  const invalid = (e: unknown) =>
    e instanceof WolvyError && e.code === 'invalid_argument';
  for (const videoId of [undefined, null, 42, {}, ['v'], 'undefined!', '']) {
    assert.throws(() => checkVideoId(videoId), invalid, String(videoId));
    assert.throws(
      () =>
        checkVideo({
          videoId,
          accountId: 42,
          viewerToken: 't',
        } as unknown as Parameters<typeof checkVideo>[0]),
      invalid,
      String(videoId)
    );
  }
  assert.equal(checkVideoId('a-b_C9'), 'a-b_C9');
  for (const video of [undefined, null, 'v', 42]) {
    assert.throws(
      () => checkVideo(video as unknown as Parameters<typeof checkVideo>[0]),
      invalid,
      String(video)
    );
  }
  for (const viewerToken of [undefined, null, 42, { t: 1 }]) {
    assert.throws(
      () =>
        checkVideo({
          videoId: 'v',
          accountId: 42,
          viewerToken,
        } as unknown as Parameters<typeof checkVideo>[0]),
      invalid
    );
  }
  assert.throws(
    () =>
      checkVideo({
        videoId: 'v',
        accountId: 42,
        viewerToken: 't',
        tokenProvider: 'not a function',
      } as unknown as Parameters<typeof checkVideo>[0]),
    invalid
  );
  for (const maxHeight of [undefined, '720', NaN, Infinity]) {
    assert.throws(() => checkMaxHeight(maxHeight), invalid, String(maxHeight));
  }
  assert.equal(checkMaxHeight(480), 480);
});

test('the player colour reads as a positive 0xAARRGGBB on both platforms', () => {
  // Android sends the colour as a signed 32-bit number, iOS as a positive one.
  const android = parseVideoInfo(
    JSON.stringify({
      chapters: [],
      moments: [],
      viewerId: null,
      playerColor: 0xff1e88e5 - 2 ** 32,
      poster: null,
    })
  );
  const ios = parseVideoInfo(
    JSON.stringify({
      chapters: [],
      moments: [],
      viewerId: 'u1',
      playerColor: 0xff1e88e5,
      poster: null,
    })
  );
  assert.equal(android?.playerColor, 0xff1e88e5);
  assert.equal(ios?.playerColor, 0xff1e88e5);
  assert.equal(ios?.viewerId, 'u1');
  assert.equal(argbColor(null), null);
  assert.equal(argbColor('#1E88E5'), null);
  assert.equal(parseVideoInfo('null'), null);
  assert.equal(parseVideoInfo('not json'), null);
});

test('a failing player token provider answers with its message', async () => {
  const ref = {
    current: {
      videoId: 'v',
      accountId: 42,
      viewerToken: 'old',
      tokenProvider: async (): Promise<string> => {
        throw new Error('server down');
      },
    },
  };
  assert.deepEqual(await answerTokenRequest('v', ref), {
    token: '',
    error: 'server down',
  });
});

test('base64, standard and URL-safe, padded or not', () => {
  assert.equal(decodeBase64('NDI='), '42');
  assert.equal(decodeBase64('NDI'), '42');
  assert.equal(decodeBase64('aGk_'), 'hi?');
  assert.equal(decodeBase64('aGk/'), 'hi?');
  assert.equal(decodeBase64('N'), null);
  assert.equal(decodeBase64('N!I='), null);
});

test('parses every native event', () => {
  assert.deepEqual(
    parseEvent('progress', '{"percent":90.5,"seconds":108,"duration":120}'),
    {
      name: 'progress',
      progress: { percent: 90.5, seconds: 108, duration: 120 },
    }
  );
  assert.deepEqual(
    parseEvent(
      'qualitychange',
      '{"available":[480,360],"selected":null,"playing":480}'
    ),
    {
      name: 'qualitychange',
      qualities: { available: [480, 360], selected: null, playing: 480 },
    }
  );
  assert.deepEqual(parseEvent('captionschange', '{"active":null}'), {
    name: 'captionschange',
    active: null,
  });
  assert.deepEqual(parseEvent('ended', '{}'), { name: 'ended' });
  const e = parseEvent(
    'error',
    '{"code":"device_not_supported","message":"needs L1","reason":"hardware_drm_required"}'
  );
  if (!e || e.name !== 'error') throw new Error('expected an error event');
  assert.ok(e.error instanceof WolvyError);
  assert.equal(e.error.code, 'device_not_supported');
  assert.equal(e.error.reason, 'hardware_drm_required');
  assert.deepEqual(parseEvent('screencapturechange', '{"captured":true}'), {
    name: 'screencapturechange',
    captured: true,
  });
  assert.deepEqual(parseEvent('captioncue', '{"text":null}'), {
    name: 'captioncue',
    text: null,
  });
  assert.equal(parseEvent('nope', '{}'), null);
  assert.equal(parseEvent('play', 'not json'), null);
});

test('native rejections become WolvyError', () => {
  const e = toWolvyError({
    code: 'playback_error',
    message: 'no',
    userInfo: { reason: 'app_not_allowed' },
  });
  assert.equal(e.code, 'playback_error');
  assert.equal(e.reason, 'app_not_allowed');
  assert.equal(
    toWolvyError({ code: 'something_else', message: 'x' }).code,
    'failed'
  );
  assert.equal(toWolvyError(null).code, 'failed');
});

test('codes and speeds match the web Player API', () => {
  assert.deepEqual(
    [...WOLVY_ERROR_CODES],
    [
      'network_error',
      'playback_error',
      'device_not_supported',
      'not_ready',
      'invalid_argument',
      'destroyed',
      'failed',
    ]
  );
  assert.deepEqual([...WOLVY_PLAYBACK_RATES], [0.5, 0.75, 1, 1.25, 1.5, 2]);
});

test('the ready state carries attested (app protection)', () => {
  const proven = parseEvent(
    'ready',
    '{"currentTime":0,"duration":81.5,"paused":true,"muted":false,"volume":1,"playbackRate":1,"attested":true}'
  );
  assert.equal(proven?.name, 'ready');
  assert.equal(proven?.name === 'ready' && proven.state.attested, true);
  assert.equal(proven?.name === 'ready' && proven.state.duration, 81.5);
  // An older native side sends no attested: false, never undefined.
  const older = parseEvent(
    'ready',
    '{"currentTime":0,"duration":10,"paused":true,"muted":false,"volume":1,"playbackRate":1}'
  );
  assert.equal(older?.name === 'ready' && older.state.attested, false);
});

const downloaded = {
  videoId: 'vid',
  accountId: 42,
  title: null,
  state: 'downloaded',
  percent: 100,
  bytes: 7800000,
  height: 720,
  expiresAt: 1765900000,
  error: null,
};

test('reads downloads as the native side sends them', () => {
  const all = parseDownloads(
    JSON.stringify([
      downloaded,
      {
        videoId: 'v2',
        accountId: 42,
        state: 'revoked',
        percent: 0,
        bytes: 0,
        error: {
          code: 'network_error',
          message: 'This download was removed.',
          reason: 'download_revoked',
        },
      },
    ])
  );
  assert.deepEqual(
    all.map((d) => d.state),
    ['downloaded', 'revoked']
  );
  assert.equal(all[0]?.height, 720);
  assert.equal(all[0]?.expiresAt, 1765900000);
  assert.equal(all[0]?.error, null);
  assert.ok(all[1]?.error instanceof WolvyError);
  assert.equal(all[1]?.error?.reason, 'download_revoked');
  assert.equal(all[1]?.height, null);
  assert.deepEqual(parseDownloads('not json'), []);
  assert.equal(parseDownload('null'), null);
  assert.equal(parseDownload(JSON.stringify(downloaded))?.bytes, 7800000);
});

test('an unknown download state reads as failed', () => {
  assert.equal(
    parseDownload(JSON.stringify({ ...downloaded, state: 'something new' }))
      ?.state,
    'failed'
  );
  assert.deepEqual(WOLVY_DOWNLOAD_STATES, [
    'queued',
    'downloading',
    'paused',
    'downloaded',
    'expired',
    'revoked',
    'failed',
  ]);
});

test('reads download events', () => {
  const progress = parseDownloadEvent(
    'downloadProgress',
    JSON.stringify({
      download: { ...downloaded, state: 'downloading', percent: 29.6 },
    })
  );
  assert.equal(progress?.name, 'downloadProgress');
  assert.equal(
    progress?.name === 'downloadProgress' ? progress.download.percent : 0,
    29.6
  );
  const failed = parseDownloadEvent(
    'downloadFailed',
    JSON.stringify({
      download: { ...downloaded, state: 'failed' },
      error: {
        code: 'network_error',
        message: 'Too many devices.',
        reason: 'device_limit',
      },
    })
  );
  assert.equal(
    failed?.name === 'downloadFailed' ? failed.error.reason : null,
    'device_limit'
  );
  const removed = parseDownloadEvent(
    'downloadRemoved',
    JSON.stringify({ videoId: 'vid' })
  );
  assert.deepEqual(removed, { name: 'downloadRemoved', videoId: 'vid' });
  assert.equal(parseDownloadEvent('something new', '{}'), null);
  assert.equal(parseDownloadEvent('downloadState', 'not json'), null);
});

test('download renewals: the own provider first, never a token', async () => {
  const seen: string[] = [];
  const providers = new DownloadTokenProviders();
  const global = async (v: { videoId: string; viewerToken: string }) => {
    seen.push(`global ${v.videoId} ${v.viewerToken}`);
    return 'from-global';
  };
  assert.equal(providers.forRenewal('nobody', 42), null);
  providers.global = global;
  for (const id of ['a', 'b', 'c']) {
    providers.track({
      videoId: id,
      accountId: 42,
      viewerToken: 'secret',
      tokenProvider: async (v) => {
        seen.push(`own ${v.videoId} ${v.accountId} ${v.viewerToken}`);
        return `from-${id}`;
      },
    });
  }
  providers.track({ videoId: 'plain', accountId: 42, viewerToken: 'secret' });
  assert.equal(providers.size, 3);
  const ask = async (videoId: string, accountId = 42) => {
    const r = providers.forRenewal(videoId, accountId);
    return r ? r.provider(r.video) : null;
  };
  assert.equal(await ask('a'), 'from-a');
  assert.equal(await ask('plain'), 'from-global');
  assert.equal(await ask('b', 0), 'from-b'); // no account id from the native side: the kept one
  // A download again without its own provider drops the earlier one.
  providers.track({ videoId: 'b', accountId: 42, viewerToken: 'secret' });
  assert.equal(await ask('b'), 'from-global');
  providers.forget('a'); // remove()
  assert.equal(await ask('a'), 'from-global');
  assert.equal(await ask('c'), 'from-c');
  providers.forgetAll(); // removeAll()
  assert.equal(providers.size, 0);
  assert.equal(await ask('c'), 'from-global');
  assert.deepEqual(seen, [
    'own a 42 -',
    'global plain -',
    'own b 42 -',
    'global b -',
    'global a -',
    'own c 42 -',
    'global c -',
  ]);
});

test('the native side asks JavaScript while any download provider is set', () => {
  const providers = new DownloadTokenProviders();
  const own = async () => 'own';
  assert.equal(providers.any, false);
  // A video's own provider alone is enough: it stays in JavaScript.
  providers.track({
    videoId: 'a',
    accountId: 42,
    viewerToken: 't',
    tokenProvider: own,
  });
  assert.equal(providers.any, true);
  assert.equal(providers.forRenewal('a', 42)?.provider, own);
  assert.equal(providers.forRenewal('other', 42), null);
  providers.global = async () => 'global';
  providers.forget('a');
  assert.equal(providers.any, true);
  providers.global = null;
  assert.equal(providers.any, false);
  providers.track({
    videoId: 'b',
    accountId: 42,
    viewerToken: 't',
    tokenProvider: own,
  });
  providers.track({ videoId: 'b', accountId: 42, viewerToken: 't' });
  assert.equal(providers.any, false);
});

const later = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('commands given before the native view exists wait for it, in order', async () => {
  const gate = new ViewGate(60_000);
  const sent: string[] = [];
  const send = (name: string) => gate.wait().then(() => sent.push(name));
  const all = Promise.all([send('load'), send('play')]);
  await later(5);
  assert.deepEqual(sent, []);
  assert.equal(gate.opened, false);
  gate.open();
  await all;
  assert.deepEqual(sent, ['load', 'play']);
  // Once the view exists, commands go at once.
  await send('pause');
  assert.deepEqual(sent, ['load', 'play', 'pause']);
  // The native view's word is never an app event.
  assert.equal(parseEvent(VIEW_MOUNTED_EVENT, '{}'), null);
});

test('without word from the native view, waiting commands go after the limit', async () => {
  const gate = new ViewGate(10);
  const t0 = Date.now();
  await gate.wait();
  assert.ok(Date.now() - t0 >= 9);
  assert.equal(gate.opened, true);
});

test('a player removed before its view exists fails the waiting commands', async () => {
  const gate = new ViewGate(60_000);
  const waiting = gate.wait();
  gate.detach();
  await assert.rejects(waiting, (e: unknown) => {
    assert.ok(e instanceof WolvyError);
    assert.equal(e.code, 'destroyed');
    return true;
  });
});

test("StrictMode's second run of the effects keeps the waiting commands", async () => {
  const gate = new ViewGate(60_000);
  let done = false;
  const waiting = gate.wait().then(() => {
    done = true;
  });
  gate.detach();
  gate.attach();
  await later(5);
  assert.equal(done, false);
  gate.open();
  await waiting;
  assert.equal(done, true);
});
