import React, { useState, useEffect, useRef } from 'react';
import { View, Text, Button, TextInput, ScrollView, TouchableOpacity, Share, StyleSheet, Alert, PermissionsAndroid, Platform } from 'react-native';
import { initWhisper } from 'whisper.rn';
import { initLlama } from 'llama.rn';
import * as FileSystem from 'expo-file-system/legacy';
import { createAudioPlayer } from 'expo-audio';

const W_URL = "https://huggingface.co" + "/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin";
const L_URL = "https://huggingface.co" + "/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf";

export default function App() {
  const dir = FileSystem.documentDirectory || '';
  const wPath = `${dir}ggml-tiny.bin`;
  const lPath = `${dir}qwen.gguf`;
  const dbPath = `${dir}db.json`;
  const [ready, setReady] = useState(false);
  const [dl, setDl] = useState('');
  const [status, setStatus] = useState('Ready');
  const [rec, setRec] = useState(false);
  const [vad, setVad] = useState(true);
  const [audio, setAudio] = useState<string | null>(null);
  const sndRef = useRef<any>(null);
  const startRef = useRef(0);
  const stopRef = useRef<(() => Promise<void>) | null>(null);
  const wCtxRef = useRef<any>(null);
  const [segs, setSegs] = useState<any[]>([]);
  const [text, setText] = useState('');
  const [trans, setTrans] = useState('');
  const [sum, setSum] = useState('');
  const [title, setTitle] = useState('New Recording');
  const [tags, setTags] = useState('');
  const [marks, setMarks] = useState<number[]>([]);
  const [mode, setMode] = useState<'Meeting' | 'Lecture' | 'Interview'>('Meeting');
  const [lang, setLang] = useState('Spanish');
  const [split, setSplit] = useState(false);
  const [q, setQ] = useState('');
  const [list, setList] = useState<any[]>([]);
  useEffect(() => {
    (async () => {
      if (Platform.OS === 'android') {
        await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
      }
      if ((await FileSystem.getInfoAsync(wPath)).exists && (await FileSystem.getInfoAsync(lPath)).exists) {
        setReady(true);
      }
      if ((await FileSystem.getInfoAsync(dbPath)).exists) {
        setList(JSON.parse(await FileSystem.readAsStringAsync(dbPath)));
      }
    })();
  }, []);

  const downloadModels = async () => {
    try {
      setDl('Downloading Speech (~75 MB)...');
      await FileSystem.downloadAsync(W_URL, wPath);
      setDl('Downloading AI (~400 MB)...');
      await FileSystem.downloadAsync(L_URL, lPath);
      setDl('');
      setReady(true);
      Alert.alert('Ready', 'Offline AI models installed!');
    } catch {
      setDl('Failed. Check Wi-Fi and retry.');
    }
  };

  const startRec = async () => {
    if (!ready) return;
    setStatus('Loading speech...');
    setSegs([]); setText(''); setTrans(''); setSum(''); setMarks([]);
    const wCtx = await initWhisper({ filePath: wPath.slice(7) });
    wCtxRef.current = wCtx;
    setRec(true);
    setStatus('Listening...');
    startRef.current = Date.now();
    const path = `${dir}rec_${Date.now()}.wav`;
    setAudio(path);
    const { stop, subscribe } = await wCtx.transcribeRealtime({
      audioOutputPath: path.slice(7), language: 'auto', useVad: vad,
      tdrzEnable: true, realtimeAudioSec: 3600, realtimeAudioSliceSec: 4,
    });
    subscribe((e: any) => {
      if (e.data?.result) setText(e.data.result.replace(/\[SPEAKER_TURN\]/g, '\n[Speaker]: '));
      if (e.data?.segments) setSegs(e.data.segments);
    });
    stopRef.current = stop;
  };
  const addMark = () => {
    if (rec) setMarks(p => [...p, Math.floor((Date.now() - startRef.current) / 1000)]);
  };

  const stopRec = async () => {
    if (stopRef.current) await stopRef.current();
    setRec(false);
    if (wCtxRef.current) { await wCtxRef.current.release(); wCtxRef.current = null; }
    let t=text.trim();if(!t&&wCtxRef.current&&audio){const r=await wCtxRef.current.transcribe(audio.slice(7),{language:'en'}).promise;t=(r?.result||'').trim();if(t)setText(t);}if(!t){setStatus('Ready');Alert.alert('No speech','Try VAD OFF');return;}

    setStatus('Loading AI writer...');
    const llama = await initLlama({ model: lPath.slice(7), n_ctx: 1536 });
    const prompts = {
      Meeting: 'Extract key decisions and action items in bullet points.',
      Lecture: 'List key definitions and main concepts in bullet points.',
      Interview: 'Summarize main Q&A highlights.',
    };
    const bm = marks.length ? `Highlight moments at seconds: ${marks.join(', ')}.` : '';

    setStatus('Summarizing...');
    const sRes = await llama.completion({
      prompt: `<|im_start|>user\n${prompts[mode]} ${bm}\n\n${text}<|im_end|>\n<|im_start|>assistant\n`,
      n_predict: 200, temperature: 0.2,
    });
    const fSum = sRes.text.trim();
    setSum(fSum);

    setStatus(`Translating to ${lang}...`);
    const tRes = await llama.completion({
      prompt: `<|im_start|>user\nTranslate accurately into ${lang}. Output only translation:\n\n${text}<|im_end|>\n<|im_start|>assistant\n`,
      n_predict: 250, temperature: 0.2,
    });
    const fTrans = tRes.text.trim();
    setTrans(fTrans);

    setStatus('Creating title...');
    const mRes = await llama.completion({
      prompt: `<|im_start|>user\nGive a 4-word title and 3 hashtags. Format: Title | #tag1 #tag2 #tag3\n\n${text}<|im_end|>\n<|im_start|>assistant\n`,
      n_predict: 35, temperature: 0.3,
    });
    const [gT, gTags] = mRes.text.trim().split('|');
    const cTitle = gT?.trim() || 'Voice Note';
    const cTags = gTags?.trim() || '#recording';
    setTitle(cTitle); setTags(cTags);

    await llama.release();
    setStatus('Ready');

    const item = { id: Date.now().toString(), title: cTitle, tags: cTags, audioPath: audio || '', segments: segs, transcript: text, translation: fTrans, summary: fSum, bookmarks: marks };
    const next = [item, ...list];
    setList(next);
    await FileSystem.writeAsStringAsync(dbPath, JSON.stringify(next));
  };

  const playAt = async (sec: number) => {
    if (!audio) return;
    if (sndRef.current) { await sndRef.current.seekTo(sec); sndRef.current.play(); return; }
    const sound = createAudioPlayer({ uri: audio }); await sound.seekTo(sec); sound.play();
    sndRef.current = sound;
  };

  const exportAll = async () => {
    await Share.share({ title, message: `${title} (${tags})\n\nSUMMARY (${mode}):\n${sum}\n\nTRANSLATION (${lang}):\n${trans}\n\nTRANSCRIPT:\n${text}` });
  };

  const nextMode = () => setMode(mode === 'Meeting' ? 'Lecture' : mode === 'Lecture' ? 'Interview' : 'Meeting');
  const nextLang = () => setLang(lang === 'Spanish' ? 'French' : lang === 'French' ? 'German' : 'Spanish');

  if (split) {
    return (
      <View style={st.splitWrap}>
        <View style={[st.splitBox, st.flip]}>
          <Text style={st.dim}>Partner ({lang})</Text>
          <ScrollView><Text style={st.big}>{trans || 'Shows after speaking...'}</Text></ScrollView>
        </View>
        <View style={st.row}>
          <Button title={rec ? '■ Stop' : '● Speak'} onPress={rec ? stopRec : startRec} />
          <Button title="Exit Split" onPress={() => setSplit(false)} />
        </View>
        <View style={st.splitBox}>
          <Text style={st.dim}>You</Text>
          <ScrollView><Text style={st.big}>{text || 'Tap Speak...'}</Text></ScrollView>
        </View>
      </View>
    );
  }

  const shown = list.filter(x => x.title.toLowerCase().includes(q.toLowerCase()) || x.transcript.toLowerCase().includes(q.toLowerCase()) || x.tags.toLowerCase().includes(q.toLowerCase()));

  return (
    <ScrollView style={st.wrap}>
      <Text style={st.h1}>{title}</Text>
      {tags ? <Text style={st.tag}>{tags}</Text> : null}
      <Text style={st.sub}>Status: {status}</Text>
      {!ready && (
        <View style={st.dlBox}>
          <Text style={st.dlTxt}>{dl || 'Tap below on Wi-Fi to download offline AI models (~475 MB).'}</Text>
          <Button title="Download Offline AI Models" onPress={downloadModels} disabled={!!dl} />
        </View>
      )}
      <View style={st.row}>
        <Button title={rec ? '■ Stop' : '● Record'} color={rec ? '#d9534f' : '#28a745'} onPress={rec ? stopRec : startRec} disabled={!ready} />
        <Button title="🚩 Flag" onPress={addMark} disabled={!rec} />
        <Button title="▶ Play" onPress={() => playAt(0)} disabled={!audio || rec} />
        <Button title="📤 Export" onPress={exportAll} disabled={!text} />
      </View>
      <View style={st.row}>
        <Button title={`Mode: ${mode}`} onPress={nextMode} />
        <Button title={`VAD: ${vad ? 'ON' : 'OFF'}`} onPress={() => setVad(!vad)} />
        <Button title="⇄ 2-Way" onPress={() => setSplit(true)} />
      </View>
      {marks.length > 0 && <Text style={st.flag}>🚩 Flagged: {marks.map(m => `${m}s`).join(', ')}</Text>}
      <Text style={st.h2}>Transcript (Tap line to seek)</Text>
      <View style={st.card}>
        {segs.length ? segs.map((s, i) => (
          <TouchableOpacity key={i} onPress={() => playAt(s.t0 / 100)}>
            <Text style={st.line}><Text style={st.ts}>[{Math.floor(s.t0 / 100)}s] </Text>{s.text.replace(/\[SPEAKER_TURN\]/g, '\n[Speaker]: ')}</Text>
          </TouchableOpacity>
        )) : <Text>{text || 'Ready to record...'}</Text>}
      </View>
      <Text style={st.h2}>AI Summary ({mode})</Text>
      <View style={st.card}><Text>{sum || 'Appears after stopping...'}</Text></View>
      <View style={st.rowBetween}>
        <Text style={st.h2}>Translation ({lang})</Text>
        <Button title="Switch Lang" onPress={nextLang} />
      </View>
      <View style={st.card}><Text>{trans || 'Appears after stopping...'}</Text></View>
      <Text style={st.h2}>Saved ({shown.length})</Text>
      <TextInput style={st.input} placeholder="Search keywords or #tags..." value={q} onChangeText={setQ} />
      {shown.map(item => (
        <TouchableOpacity key={item.id} style={st.item} onPress={() => {
          setTitle(item.title); setTags(item.tags); setAudio(item.audioPath); setSegs(item.segments);
          setText(item.transcript); setTrans(item.translation); setSum(item.summary); setMarks(item.bookmarks);
        }}>
          <Text style={st.bold}>{item.title}</Text>
          <Text style={st.tag}>{item.tags}</Text>
        </TouchableOpacity>
      ))}
      <View style={st.space} />
    </ScrollView>
  );
}

const st = StyleSheet.create({
  wrap: { flex: 1, padding: 16, marginTop: 30, backgroundColor: '#fff' },
  h1: { fontSize: 20, fontWeight: 'bold', textAlign: 'center' },
  tag: { fontSize: 12, color: '#0066cc', textAlign: 'center', marginBottom: 4 },
  sub: { fontSize: 12, color: '#666', textAlign: 'center', marginBottom: 10 },
  dlBox: { padding: 14, backgroundColor: '#e8f4fd', borderRadius: 8, marginBottom: 12 },
  dlTxt: { marginBottom: 8, textAlign: 'center', color: '#004085' },
  row: { flexDirection: 'row', justifyContent: 'space-around', marginVertical: 6 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 },
  h2: { fontSize: 15, fontWeight: '700', marginTop: 12, marginBottom: 4 },
  card: { padding: 12, backgroundColor: '#f4f4f6', borderRadius: 8, minHeight: 65 },
  line: { marginBottom: 6, lineHeight: 20 },
  ts: { color: '#0066cc', fontWeight: '600' },
  flag: { color: '#d9534f', fontSize: 12, textAlign: 'center', marginVertical: 4 },
  input: { borderWidth: 1, borderColor: '#ccc', borderRadius: 8, padding: 8, marginBottom: 8 },
  item: { padding: 10, borderBottomWidth: 1, borderColor: '#eee' },
  bold: { fontWeight: '600' },
  splitWrap: { flex: 1, backgroundColor: '#111', padding: 16, justifyContent: 'space-between' },
  splitBox: { flex: 1, backgroundColor: '#222', borderRadius: 12, padding: 16 },
  flip: { transform: [{ rotate: '180deg' }] },
  dim: { color: '#aaa', fontSize: 12, marginBottom: 6 },
  big: { color: '#fff', fontSize: 18 },
  space: { height: 50 },
});
