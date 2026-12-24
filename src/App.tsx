import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import './App.css';

export default function App() {
  return <div className="app">
    <nav aria-label="Tockery"><div className="brand"><img src="/tockery-icon.svg" alt="" />Tockery</div></nav>
    <main><Card><CardHeader><CardTitle>Tracker</CardTitle></CardHeader>
      <CardContent>Zeiterfassung für ERPNext</CardContent>
    </Card></main>
  </div>;
}
