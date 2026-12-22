import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

const API = globalThis.DEMO_API ?? `${import.meta.env.VITE_API_URL}/todos/1`;

function useRoute() {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const sync = () => setPath(location.pathname);
    addEventListener('popstate', sync);
    return () => removeEventListener('popstate', sync);
  }, []);
  return [path, (to) => { history.pushState(null, '', to); setPath(to); }];
}

function Home() {
  const [phrase, setPhrase] = useState('…');
  useEffect(() => { fetch('/datos.json').then((r) => r.json()).then((d) => setPhrase(d.frase)); }, []);
  return (
    <section>
      <img src="/logo.svg" width="72" alt="Logo" />
      <h1>Hola desde tu app</h1>
      <p id="local">{phrase}</p>
    </section>
  );
}

function Notes() {
  const [n, setN] = useState(() => Number(localStorage.getItem('contador') ?? 0));
  useEffect(() => { localStorage.setItem('contador', String(n)); }, [n]);
  return (
    <section>
      <h1>Datos guardados</h1>
      <p id="contador">{n}</p>
      <button id="sumar" onClick={() => setN(n + 1)}>Sumar</button>
      <p>Cierra la app y vuelve a abrirla: el número sigue aquí.</p>
    </section>
  );
}

function Api() {
  const [state, setState] = useState('Sin consultar');
  const load = () => {
    setState('Consultando…');
    fetch(API).then((r) => r.json()).then((d) => setState(`Respuesta: ${d.title}`)).catch(() => setState('Sin conexión'));
  };
  return (
    <section>
      <h1>API externa</h1>
      <p id="api">{state}</p>
      <button id="consultar" onClick={load}>Consultar</button>
    </section>
  );
}

const PAGES = { '/': ['Inicio', Home], '/datos': ['Datos', Notes], '/api': ['API', Api] };

function App() {
  const [path, go] = useRoute();
  const Page = (PAGES[path] ?? PAGES['/'])[1];
  return (
    <>
      <main><Page /></main>
      <nav>
        {Object.entries(PAGES).map(([to, [label]]) => (
          <a key={to} href={to} aria-current={to === path ? 'page' : undefined} onClick={(e) => { e.preventDefault(); go(to); }}>{label}</a>
        ))}
      </nav>
    </>
  );
}

createRoot(document.getElementById('root')).render(<App />);
