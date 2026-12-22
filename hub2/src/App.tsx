import { useEffect, useState } from 'react';
import { Shell, type RouteId, ROUTES } from './components/Shell';
import { Today } from './features/Today';
import { Plan } from './features/Plan';
import { Track } from './features/Track';
import { Insights } from './features/Insights';
import { More } from './features/More';

/** Parse '#/plan/tasks' into a top route and an optional sub-route. */
function parse(hash: string): { top: RouteId; sub: string } {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const top = (ROUTES.find((r) => r.id === parts[0])?.id ?? 'today') as RouteId;
  return { top, sub: parts[1] ?? '' };
}

function useRoute() {
  const [route, setRoute] = useState(() => parse(window.location.hash));
  useEffect(() => {
    const on = () => setRoute(parse(window.location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

export function App() {
  const { top, sub } = useRoute();
  const page =
    top === 'today' ? <Today /> :
    top === 'plan' ? <Plan sub={sub} /> :
    top === 'track' ? <Track sub={sub} /> :
    top === 'insights' ? <Insights sub={sub} /> :
    <More />;
  return <Shell current={top}>{page}</Shell>;
}
