/**
 * The Wolvy React Native SDK's example: paste the embed_url that your server gets from
 * POST /v1/videos/{id}/playback-tokens and press Play. In a real app the three values come from
 * your own server, and the viewer token is never made in the app. Download needs a token made
 * with allow_download, offline on for the account and app protection set up for this app.
 * Mount test opens a screen that mounts a new player from a button press, as a lesson screen does.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Button,
  PermissionsAndroid,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native';
import {
  WolvyDownloads,
  WolvyPlayer,
  videoFromEmbedUrl,
  type WolvyDownload,
  type WolvyPlayerHandle,
  type WolvyVideo,
} from '@wolvy/react-native';

function describe(d: WolvyDownload): string {
  const ends = d.expiresAt
    ? new Date(d.expiresAt * 1000).toISOString().slice(0, 16).replace('T', ' ')
    : '–';
  const mb = (d.bytes / 1e6).toFixed(1);
  return `${d.videoId} ${d.state} ${d.percent.toFixed(1)} % ${mb} MB${d.height ? ` ${d.height}p` : ''} ends ${ends}${d.error ? ` (${d.error.reason})` : ''}`;
}

type Log = (line: string) => void;

/**
 * Mounts a new player from a button press, as an app's lesson screen does: with the `video` prop,
 * or with ref.load() from the screen's own effect. Both run before React Native has made the
 * player's native view; the player holds them until the view exists, then loads.
 */
function MountTest({
  video,
  add,
  onBack,
}: {
  video: WolvyVideo;
  add: Log;
  onBack: () => void;
}) {
  const [how, setHow] = useState<'prop' | 'effect' | null>(null);
  const [count, setCount] = useState(0);
  const mount = (h: 'prop' | 'effect') => {
    add(
      h === 'prop'
        ? 'mount with video={…}'
        : 'mount, then ref.load() in an effect'
    );
    setHow(h);
    setCount((c) => c + 1);
  };
  return (
    <View>
      <View style={styles.row}>
        <Button title="Back" onPress={onBack} />
        <Button title="Mount: video prop" onPress={() => mount('prop')} />
        <Button title="Mount: load()" onPress={() => mount('effect')} />
        <Button title="Unmount" onPress={() => setHow(null)} />
      </View>
      {how === 'prop' && (
        <WolvyPlayer
          key={count}
          style={styles.player}
          video={video}
          onReady={(s) => add(`ready, ${Math.round(s.duration)} s`)}
          onPlay={(t) => add(`play at ${t.toFixed(1)}`)}
          onError={(e) => add(`error ${e.code} (${e.reason}): ${e.message}`)}
        />
      )}
      {how === 'effect' && <LoadInEffect key={count} video={video} add={add} />}
    </View>
  );
}

/** A screen that loads its player from its own effect, right after it mounts. */
function LoadInEffect({ video, add }: { video: WolvyVideo; add: Log }) {
  const player = useRef<WolvyPlayerHandle>(null);
  useEffect(() => {
    player.current?.load(video).then(
      () => add('load() from the effect: sent'),
      (e: { code?: string; message?: string }) =>
        add(`load() from the effect: ${e.code} ${e.message}`)
    );
  }, [video, add]);
  return (
    <WolvyPlayer
      ref={player}
      style={styles.player}
      onReady={(s) => add(`ready, ${Math.round(s.duration)} s`)}
      onPlay={(t) => add(`play at ${t.toFixed(1)}`)}
      onError={(e) => add(`error ${e.code} (${e.reason}): ${e.message}`)}
    />
  );
}

export default function App() {
  const player = useRef<WolvyPlayerHandle>(null);
  const [text, setText] = useState('');
  const [log, setLog] = useState<string[]>([]);
  const [fullscreen, setFullscreen] = useState(false);
  const [mountTest, setMountTest] = useState<WolvyVideo | null>(null);
  const add = useCallback(
    (line: string) =>
      setLog((l) =>
        [`${new Date().toISOString().slice(11, 19)}  ${line}`, ...l].slice(
          0,
          200
        )
      ),
    []
  );

  useEffect(() => {
    const sub = WolvyDownloads.addListener((e) => {
      switch (e.name) {
        case 'downloadProgress':
        case 'downloadState':
          add(`⇣ ${describe(e.download)}`);
          break;
        case 'downloadFailed':
          add(
            `⇣ ✗ ${e.download.videoId} ${e.error.reason ?? e.error.code}: ${e.error.message}`
          );
          break;
        case 'downloadRemoved':
          add(`⇣ removed ${e.videoId}`);
          break;
      }
    });
    return () => sub.remove();
  }, [add]);

  const parse = (): WolvyVideo | null => {
    try {
      // A real app passes a tokenProvider: (v) => myServer.freshViewerToken(v.videoId)
      return videoFromEmbedUrl(text);
    } catch (e) {
      add(`not an embed URL with a viewer token: ${(e as Error).message}`);
      return null;
    }
  };

  /** Plays the downloaded copy when there is one, unless stream. */
  const play = async (stream = false) => {
    const v = parse();
    if (!v) return;
    try {
      const local =
        !stream &&
        (await WolvyDownloads.get(v.videoId))?.state === 'downloaded';
      await player.current!.load(v, true, !stream);
      add(
        `load ${v.videoId}${stream ? ' (stream)' : local ? ' (the downloaded copy)' : ''}`
      );
    } catch (e) {
      const err = e as { code?: string; reason?: string; message?: string };
      add(`error ${err.code} (${err.reason}): ${err.message}`);
    }
  };

  const list = async () => {
    try {
      const all = await WolvyDownloads.list();
      add(`downloads: ${all.length}`);
      all.forEach((d) => add(`   ${describe(d)}`));
    } catch (e) {
      add(`list: ${(e as Error).message}`);
    }
  };

  const tryCall = async (label: string, fn: () => Promise<unknown>) => {
    try {
      const r = await fn();
      add(r === undefined ? label : `${label} → ${JSON.stringify(r)}`);
    } catch (e) {
      const err = e as { code?: string; message?: string };
      add(`${label}: ${err.code} ${err.message}`);
    }
  };

  if (mountTest) {
    return (
      <SafeAreaView style={styles.root}>
        <MountTest
          video={mountTest}
          add={add}
          onBack={() => setMountTest(null)}
        />
        <ScrollView style={styles.log}>
          {log.map((l, i) => (
            <Text key={i} selectable style={styles.line}>
              {l}
            </Text>
          ))}
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.root}>
      {!fullscreen && (
        <View>
          <TextInput
            style={styles.input}
            value={text}
            onChangeText={setText}
            placeholder="embed_url from your server (https://embed.wolvy.stream/…?vt=…)"
            placeholderTextColor="#999"
            autoCapitalize="none"
            autoCorrect={false}
          />
          <View style={styles.row}>
            <Button title="Play" onPress={() => play()} />
            <Button title="Stream" onPress={() => play(true)} />
            <Button
              title="Pause"
              onPress={() => tryCall('pause()', () => player.current!.pause())}
            />
            <Button
              title="Progress"
              onPress={() =>
                tryCall('getProgress()', () => player.current!.getProgress())
              }
            />
            <Button
              title="+10 s"
              onPress={() =>
                tryCall('seek', async () =>
                  player.current!.seek(
                    (await player.current!.getState()).currentTime + 10
                  )
                )
              }
            />
          </View>
          <View style={styles.row}>
            <Button
              title="Download"
              onPress={async () => {
                const v = parse();
                if (!v) return;
                // Android 13+: the download's progress notification needs this permission.
                if (Platform.OS === 'android' && Platform.Version >= 33) {
                  await PermissionsAndroid.request(
                    PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS
                  );
                }
                tryCall(`download ${v.videoId}`, () =>
                  WolvyDownloads.download(v)
                );
              }}
            />
            <Button
              title="Remove"
              onPress={() => {
                const v = parse();
                if (v)
                  tryCall(`remove ${v.videoId}`, () =>
                    WolvyDownloads.remove(v.videoId)
                  );
              }}
            />
            <Button title="List" onPress={list} />
            <Button
              title="Sync"
              onPress={() => tryCall('sync', () => WolvyDownloads.sync())}
            />
          </View>
          <View style={styles.row}>
            <Button
              title="Mount test"
              onPress={() => {
                const v = parse();
                if (v) setMountTest(v);
              }}
            />
          </View>
        </View>
      )}
      <WolvyPlayer
        ref={player}
        style={fullscreen ? styles.full : styles.player}
        onReady={(s) => add(`ready, ${Math.round(s.duration)} s`)}
        onPlay={(t) => add(`play at ${t.toFixed(1)}`)}
        onPause={(t) => add(`pause at ${t.toFixed(1)}`)}
        onEnded={() => add('ended')}
        onSeeked={(t) => add(`seeked to ${t.toFixed(1)}`)}
        onProgress={(p) => add(`progress ${p.percent} % (${p.seconds} s)`)}
        onQualityChange={(q) =>
          add(
            `quality ${JSON.stringify(q.available)}, picked ${q.selected ?? 'auto'}, playing ${q.playing}`
          )
        }
        onCaptionsChange={(a) => add(`captions ${a ?? 'off'}`)}
        onRateChange={(r) => add(`speed ${r}`)}
        onError={(e) => add(`error ${e.code} (${e.reason}): ${e.message}`)}
        onFullscreenChange={(f) => {
          setFullscreen(f);
          add(`fullscreen ${f}`);
        }}
      />
      {!fullscreen && (
        <ScrollView style={styles.log}>
          {log.map((l, i) => (
            <Text key={i} selectable style={styles.line}>
              {l}
            </Text>
          ))}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#111' },
  input: {
    color: '#fff',
    borderColor: '#555',
    borderWidth: 1,
    margin: 8,
    padding: 8,
    borderRadius: 6,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginBottom: 8,
  },
  player: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000' },
  full: { flex: 1, backgroundColor: '#000' },
  log: { flex: 1, padding: 8 },
  line: { color: '#ccc', fontSize: 11 },
});
