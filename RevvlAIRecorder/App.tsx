import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  FlatList,
  Alert,
  ActivityIndicator,
  SafeAreaView,
} from 'react-native';
import {
  useAudioRecorder,
  useAudioPlayer,
  AudioModule,
  RecordingPresets,
} from 'expo-audio';
import * as FileSystem from 'expo-file-system';

// OPTIONAL: Paste your OpenAI API key below to enable AI speech-to-text transcription.
const OPENAI_API_KEY = '';

interface RecordingItem {
  id: string;
  name: string;
  uri: string;
  transcript: string;
}

export default function App() {
  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [isRecording, setIsRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [recordings, setRecordings] = useState<RecordingItem[]>([]);
  const [playingUri, setPlayingUri] = useState<string | null>(null);
  const [transcribingId, setTranscribingId] = useState<string | null>(null);

  const player = useAudioPlayer(playingUri);

  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | null = null;
    if (isRecording) {
      interval = setInterval(() => {
        setSeconds((prev) => prev + 1);
      }, 1000);
    } else if (interval) {
      clearInterval(interval);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [isRecording]);

  useEffect(() => {
    loadSavedRecordings();
  }, []);

  const loadSavedRecordings = async () => {
    try {
      const baseDir = FileSystem.documentDirectory;
      if (!baseDir) return;
      const dir = baseDir + 'recordings/';
      const dirInfo = await FileSystem.getInfoAsync(dir);
      if (!dirInfo.exists) {
        await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
        return;
      }
      const files = await FileSystem.readDirectoryAsync(dir);
      const loaded: RecordingItem[] = files
        .filter((f) => f.endsWith('.m4a'))
        .map((filename) => ({
          id: filename,
          name: filename,
          uri: dir + filename,
          transcript: '',
        }))
        .reverse();
      setRecordings(loaded);
    } catch (err: any) {
      Alert.alert('Load Error', err.message);
    }
  };

  const startRecording = async () => {
    try {
      const status = await AudioModule.requestRecordingPermissionsAsync();
      if (!status.granted) {
        Alert.alert(
          'Permission Denied',
          'Please enable Microphone access in your REVVL V 4G Settings > Apps > RevvlAIRecorder.'
        );
        return;
      }

      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();
      setSeconds(0);
      setIsRecording(true);
    } catch (err: any) {
      Alert.alert('Recording Failed to Start', err.message);
    }
  };

  const stopRecording = async () => {
    try {
      setIsRecording(false);
      await audioRecorder.stop();
      const tempUri = audioRecorder.uri;

      if (!tempUri) {
        Alert.alert('Save Error', 'No audio file was created.');
        return;
      }

      const baseDir = FileSystem.documentDirectory;
      if (!baseDir) return;
      const dir = baseDir + 'recordings/';
      const fileName = `Recording_${Date.now()}.m4a`;
      const permanentUri = dir + fileName;

      await FileSystem.moveAsync({
        from: tempUri,
        to: permanentUri,
      });

      const newRec: RecordingItem = {
        id: fileName,
        name: fileName,
        uri: permanentUri,
        transcript: '',
      };

      setRecordings((prev) => [newRec, ...prev]);
      Alert.alert('Saved!', 'Your recording was saved successfully.');
    } catch (err: any) {
      Alert.alert('Stop/Save Error', err.message);
    }
  };

  const playRecording = (uri: string) => {
    try {
      setPlayingUri(uri);
      setTimeout(() => {
        player.play();
      }, 100);
    } catch (err: any) {
      Alert.alert('Playback Error', err.message);
    }
  };

  const transcribeRecording = async (item: RecordingItem) => {
    if (!OPENAI_API_KEY) {
      Alert.alert(
        'API Key Needed',
        'Add your OpenAI API key in App.tsx to enable AI transcription.'
      );
      return;
    }

    try {
      setTranscribingId(item.id);
      const formData = new FormData();
      formData.append('file', {
        uri: item.uri,
        name: item.name,
        type: 'audio/m4a',
      } as any);
      formData.append('model', 'whisper-1');

      const response = await fetch('https://openai.com', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${OPENAI_API_KEY}`,
        },
        body: formData,
      });

      const data = await response.json();
      if (data.text) {
        setRecordings((prev) =>
          prev.map((r) => (r.id === item.id ? { ...r, transcript: data.text } : r))
        );
      } else {
        Alert.alert('Transcription Failed', JSON.stringify(data));
      }
    } catch (err: any) {
      Alert.alert('Network Error', err.message);
    } finally {
      setTranscribingId(null);
    }
  };

  const deleteRecording = async (item: RecordingItem) => {
    try {
      await FileSystem.deleteAsync(item.uri, { idempotent: true });
      setRecordings((prev) => prev.filter((r) => r.id !== item.id));
    } catch (err: any) {
      Alert.alert('Delete Error', err.message);
    }
  };

  const formatTime = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const remSecs = sec % 60;
    return `${mins}:${remSecs < 10 ? '0' : ''}${remSecs}`;
  };

  return (
    <SafeAreaView style={styles.container}>
      <Text style={styles.header}>REVVL AI Recorder</Text>

      <View style={styles.recorderBox}>
        <Text style={styles.timer}>{formatTime(seconds)}</Text>

        <TouchableOpacity
          style={[styles.recordBtn, isRecording && styles.stopBtn]}
          onPress={isRecording ? stopRecording : startRecording}
        >
          <Text style={styles.recordBtnText}>
            {isRecording ? 'STOP & SAVE' : 'START RECORDING'}
          </Text>
        </TouchableOpacity>
      </View>

      <Text style={styles.subHeader}>Saved Recordings ({recordings.length})</Text>

      <FlatList
        data={recordings}
        keyExtractor={(item) => item.id}
        ListEmptyComponent={
          <Text style={styles.emptyText}>No recordings yet. Tap Start Recording above.</Text>
        }
        renderItem={({ item }) => (
          <View style={styles.card}>
            <Text style={styles.fileName}>{item.name}</Text>

            <View style={styles.buttonRow}>
              <TouchableOpacity
                style={styles.actionBtn}
                onPress={() => playRecording(item.uri)}
              >
                <Text style={styles.actionText}>▶ Play</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.actionBtn, styles.aiBtn]}
                onPress={() => transcribeRecording(item)}
                disabled={transcribingId === item.id}
              >
                {transcribingId === item.id ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Text style={styles.actionText}>✨ Transcribe</Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.actionBtn, styles.delBtn]}
                onPress={() => deleteRecording(item)}
              >
                <Text style={styles.actionText}>🗑</Text>
              </TouchableOpacity>
            </View>

            {item.transcript ? (
              <View style={styles.transcriptBox}>
                <Text style={styles.transcriptLabel}>Transcript:</Text>
                <Text style={styles.transcriptText}>{item.transcript}</Text>
              </View>
            ) : null}
          </View>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f4f6f8', padding: 20, paddingTop: 45 },
  header: { fontSize: 26, fontWeight: 'bold', color: '#111', textAlign: 'center', marginBottom: 20 },
  recorderBox: {
    backgroundColor: '#fff',
    padding: 25,
    borderRadius: 16,
    alignItems: 'center',
    elevation: 3,
    marginBottom: 20,
  },
  timer: { fontSize: 48, fontWeight: 'bold', color: '#222', marginBottom: 20 },
  recordBtn: {
    backgroundColor: '#e53935',
    paddingVertical: 16,
    paddingHorizontal: 36,
    borderRadius: 50,
  },
  stopBtn: { backgroundColor: '#222' },
  recordBtnText: { color: '#fff', fontSize: 18, fontWeight: 'bold' },
  subHeader: { fontSize: 18, fontWeight: 'bold', color: '#333', marginBottom: 10 },
  emptyText: { textAlign: 'center', color: '#777', marginTop: 30 },
  card: {
    backgroundColor: '#fff',
    padding: 15,
    borderRadius: 12,
    marginBottom: 12,
    elevation: 2,
  },
  fileName: { fontSize: 14, fontWeight: '600', color: '#333', marginBottom: 10 },
  buttonRow: { flexDirection: 'row', gap: 10 },
  actionBtn: {
    backgroundColor: '#1976d2',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 8,
  },
  aiBtn: { backgroundColor: '#6a1b9a' },
  delBtn: { backgroundColor: '#757575' },
  actionText: { color: '#fff', fontWeight: 'bold', fontSize: 14 },
  transcriptBox: {
    marginTop: 12,
    padding: 10,
    backgroundColor: '#f0f4f8',
    borderRadius: 8,
  },
  transcriptLabel: { fontSize: 12, fontWeight: 'bold', color: '#555', marginBottom: 4 },
  transcriptText: { fontSize: 15, color: '#111' },
});
.audioPath); setSegs(item.segments);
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
