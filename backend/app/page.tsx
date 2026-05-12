export default function Home() {
  return (
    <main style={{ fontFamily: "system-ui", padding: "2rem", maxWidth: 720 }}>
      <h1>Learn Chinese Backend</h1>
      <p>This is the API for the Learn Chinese Chrome extension.</p>
      <ul>
        <li><code>POST /api/chat</code> — streamed AI chat</li>
        <li><code>POST /api/lookup</code> — pinyin / definition / example</li>
        <li><code>POST /api/tts</code> — ElevenLabs TTS with character timestamps</li>
        <li><code>GET /api/voices</code> — available ElevenLabs voices</li>
      </ul>
      <p>All routes require an Auth0-issued bearer token in the <code>Authorization</code> header.</p>
    </main>
  );
}
