import { Nav } from './nav';

export default function Home() {
  return <main>
    <Nav />
    <h1 id="hero-title">Island boat tours</h1>
    <p className="lead">Pick a date, choose your seats and send a request.</p>
    <section className="card"><h2>Prices</h2><p>From €45 per person.</p></section>
    <section className="card"><h2>What to bring</h2><p>Sunscreen, towel and a hat.</p></section>
    <form><button type="submit">Request a seat</button></form>
  </main>;
}
