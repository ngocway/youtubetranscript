import os
import tempfile
from flask import Flask, request, jsonify
from flask_cors import CORS

app = Flask(__name__)
CORS(app)

print("Starting Whisper AI Transcriber Server...")
whisper_model = None

def get_model():
    global whisper_model
    if whisper_model is None:
        from faster_whisper import WhisperModel
        print("Loading Whisper AI speech model (tiny.en)...")
        whisper_model = WhisperModel("tiny.en", device="cpu", compute_type="int8")
        print("Whisper AI model loaded successfully!")
    return whisper_model

@app.route('/health', methods=['GET'])
def health():
    return jsonify({'status': 'ok'})

@app.route('/transcribe', methods=['POST'])
def transcribe():
    if 'file' not in request.files:
        return jsonify({'error': 'No file uploaded'}), 400
    
    file = request.files['file']
    
    with tempfile.NamedTemporaryFile(delete=False, suffix='.mp4') as temp_file:
        file.save(temp_file.name)
        temp_path = temp_file.name
        
    try:
        model = get_model()
        segments, info = model.transcribe(temp_path, word_timestamps=True)
        results = []
        
        for idx, segment in enumerate(segments):
            words_list = []
            if segment.words:
                for w in segment.words:
                    words_list.append({
                        'text': w.word.strip(),
                        'startTime': round(w.start, 2),
                        'endTime': round(w.end, 2)
                    })
            
            results.append({
                'id': idx + 1,
                'startTime': round(segment.start, 2),
                'endTime': round(segment.end, 2),
                'duration': round(segment.end - segment.start, 2),
                'text': segment.text.strip(),
                'words': words_list
            })
            
        print(f"Transcribed {len(results)} segments successfully!")
        return jsonify({'status': 'success', 'segments': results})
    
    except Exception as e:
        print("Transcription error:", e)
        return jsonify({'error': str(e)}), 500
        
    finally:
        if os.path.exists(temp_path):
            try:
                os.remove(temp_path)
            except Exception:
                pass

if __name__ == '__main__':
    app.run(host='0.0.0.0', port=5000)
