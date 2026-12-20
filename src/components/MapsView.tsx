import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { ExternalLink, Loader2, MapPin, Navigation, Search } from 'lucide-react';
import { SafeMarkdown } from './SafeMarkdown';

interface FoundPlace {
  id: string;
  name: string;
  address: string;
  rating?: number;
  location: { lat: number; lng: number };
  googleMapsUri?: string;
}

interface GroundedSource {
  url: string;
  title?: string;
  kind: 'web' | 'place';
  snippets?: string[];
}

const QUICK_QUERIES = [
  'Aerospace thermal research laboratories',
  'Wind tunnel testing facilities',
  'Computational fluid dynamics universities',
];

const DEFAULT_CENTER = { lat: 37.4152, lng: -122.0626 };

const PlaceSearchController: React.FC<{
  query: string;
  searchNonce: number;
  onResults: (places: FoundPlace[], center?: { lat: number; lng: number }) => void;
  onLoading: (loading: boolean) => void;
  onError: (msg: string | null) => void;
}> = ({ query, searchNonce, onResults, onLoading, onError }) => {
  const placesLib = useMapsLibrary('places');
  const map = useMap();
  const lastSearchKeyRef = useRef<string>('');
  const inFlightRef = useRef<{ key: string; done: boolean } | null>(null);
  const callbacksRef = useRef({ onResults, onLoading, onError });
  callbacksRef.current = { onResults, onLoading, onError };

  useEffect(() => {
    const trimmed = query.trim();
    if (!placesLib || !trimmed) return;
    const requestKey = `${searchNonce}::${trimmed}`;
    if (lastSearchKeyRef.current === requestKey) return;
    if (inFlightRef.current?.key === requestKey && !inFlightRef.current.done) return;

    let cancelled = false;
    inFlightRef.current = { key: requestKey, done: false };
    callbacksRef.current.onLoading(true);
    callbacksRef.current.onError(null);

    const run = async () => {
      try {
        const request = {
          textQuery: trimmed,
          fields: ['id', 'displayName', 'formattedAddress', 'location', 'rating', 'googleMapsURI'],
          maxResultCount: 10,
        };
        const { places } = await placesLib.Place.searchByText(request);
        if (cancelled) return;
        lastSearchKeyRef.current = requestKey;

        const mapped: FoundPlace[] = (places ?? [])
          .filter((p) => p.location)
          .map((p) => ({
            id: p.id || `${p.displayName}-${Math.random()}`,
            name: p.displayName || 'Unnamed location',
            address: p.formattedAddress || '',
            rating: typeof p.rating === 'number' ? p.rating : undefined,
            location: {
              lat: p.location!.lat(),
              lng: p.location!.lng(),
            },
            googleMapsUri: p.googleMapsURI || undefined,
          }));

        callbacksRef.current.onResults(mapped, mapped[0]?.location);

        if (map && mapped.length > 0) {
          const bounds = new google.maps.LatLngBounds();
          mapped.forEach((m) => bounds.extend(m.location));
          map.fitBounds(bounds, 56);
        }
      } catch (err) {
        if (cancelled) return;
        lastSearchKeyRef.current = requestKey;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT') || msg.includes('429')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        callbacksRef.current.onError(
          'Unable to load place results. Check your Maps API quota or network connection.',
        );
        callbacksRef.current.onResults([]);
      } finally {
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current.done = true;
        }
        if (!cancelled) {
          callbacksRef.current.onLoading(false);
        }
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [placesLib, map, query, searchNonce]);

  return null;
};

export const MapsView: React.FC = () => {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY?.trim() || '';
  const [inputQuery, setInputQuery] = useState(QUICK_QUERIES[0]);
  const [submittedQuery, setSubmittedQuery] = useState(QUICK_QUERIES[0]);
  const [searchNonce, setSearchNonce] = useState(1);
  const [places, setPlaces] = useState<FoundPlace[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mapCenter, setMapCenter] = useState(DEFAULT_CENTER);
  const [loadingPlaces, setLoadingPlaces] = useState(false);
  const [placesError, setPlacesError] = useState<string | null>(null);

  const [groundPrompt, setGroundPrompt] = useState('What aerospace engineering or heat-transfer research labs are notable nearby?');
  const [groundAnswer, setGroundAnswer] = useState<string | null>(null);
  const [groundSources, setGroundSources] = useState<GroundedSource[]>([]);
  const [groundLoading, setGroundLoading] = useState(false);
  const [groundError, setGroundError] = useState<string | null>(null);
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(null);

  const selectedPlace = places.find((p) => p.id === selectedId) ?? null;

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputQuery.trim()) return;
    setSelectedId(null);
    setSubmittedQuery(inputQuery.trim());
    setSearchNonce((n) => n + 1);
  };

  const handleQuickQuery = (q: string) => {
    setInputQuery(q);
    setSelectedId(null);
    setSubmittedQuery(q);
    setSearchNonce((n) => n + 1);
  };

  const handleResults = useCallback((items: FoundPlace[], firstCenter?: { lat: number; lng: number }) => {
    setPlaces(items);
    if (firstCenter) setMapCenter(firstCenter);
  }, []);

  const handleUseLocation = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setUserCoords(coords);
        setMapCenter(coords);
      },
      () => {
        setGroundError('Location permission denied; searching without coordinates.');
      },
    );
  };

  const handleGroundedAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groundPrompt.trim()) return;
    setGroundLoading(true);
    setGroundError(null);
    try {
      const coords = userCoords ?? mapCenter;
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'gemini-helium',
          mode: 'maps',
          latitude: coords.lat,
          longitude: coords.lng,
          messages: [{ role: 'user', text: groundPrompt.trim() }],
        }),
      });
      if (res.status === 429) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Maps grounding request failed.');
      }
      setGroundAnswer(data.text || '');
      setGroundSources(Array.isArray(data.sources) ? data.sources : []);
    } catch (err) {
      setGroundError(err instanceof Error ? err.message : 'Unable to fetch Maps-grounded answer.');
    } finally {
      setGroundLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-mono uppercase tracking-wider text-slate-500">
            Geospatial Lab Directory
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 mt-1">
            Global Research Labs &amp; Maps Grounding
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            Live Places API (New) search paired with Gemini Maps Grounding. All lab names, addresses, ratings, and links come directly from active Google Maps API responses.
          </p>
        </div>
        <button
          onClick={handleUseLocation}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 cursor-pointer"
        >
          <Navigation className="w-3.5 h-3.5" />
          Use my location
        </button>
      </div>

      {/* Places Search Bar */}
      <div className="bg-white border border-slate-200 rounded-lg panel-surface p-4 space-y-3">
        <form onSubmit={handleSearchSubmit} className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={inputQuery}
              onChange={(e) => setInputQuery(e.target.value)}
              placeholder="Search research labs, wind tunnels, universities..."
              className="w-full pl-9 pr-3 py-2 rounded-md text-sm border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-blue-600"
            />
          </div>
          <button
            type="submit"
            disabled={loadingPlaces || !apiKey}
            className="px-4 py-2 rounded-md text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 cursor-pointer disabled:opacity-50"
          >
            {loadingPlaces ? 'Searching…' : 'Search map'}
          </button>
        </form>
        <div className="flex flex-wrap gap-2">
          {QUICK_QUERIES.map((q) => (
            <button
              key={q}
              onClick={() => handleQuickQuery(q)}
              className={`px-2.5 py-1 rounded-md text-xs border transition-colors cursor-pointer ${
                submittedQuery === q
                  ? 'border-blue-600 bg-blue-50 text-blue-800 font-medium'
                  : 'border-slate-200 text-slate-600 hover:border-slate-300 hover:text-slate-900'
              }`}
            >
              {q}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Map viewport */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg panel-surface overflow-hidden">
          {!apiKey ? (
            <div className="h-[460px] flex flex-col items-center justify-center p-8 text-center bg-slate-50">
              <MapPin className="w-8 h-8 text-slate-400 mb-3" />
              <p className="text-sm font-medium text-slate-900">
                Google Maps API key not loaded in client environment
              </p>
              <p className="text-xs text-slate-600 mt-1 max-w-md">
                Confirm Google Maps setup is enabled so <span className="font-mono">VITE_GOOGLE_MAPS_API_KEY</span> is injected into the dev server, then restart or refresh the preview. You can still use the Gemini Maps Grounding panel alongside.
              </p>
            </div>
          ) : (
            <div className="h-[460px] w-full">
              <APIProvider apiKey={apiKey} language="en" region="US">
                <GoogleMap
                  mapId="DEMO_MAP_ID"
                  defaultCenter={DEFAULT_CENTER}
                  defaultZoom={8}
                  gestureHandling="greedy"
                  internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                  className="w-full h-full"
                >
                  <PlaceSearchController
                    query={submittedQuery}
                    searchNonce={searchNonce}
                    onResults={handleResults}
                    onLoading={setLoadingPlaces}
                    onError={setPlacesError}
                  />
                  {places.map((place, index) => (
                    <AdvancedMarker
                      key={place.id}
                      position={place.location}
                      title={place.name}
                      onClick={() => setSelectedId(place.id)}
                    >
                      <Pin
                        background={selectedId === place.id ? '#2563eb' : '#0f172a'}
                        borderColor="#ffffff"
                        glyphColor="#ffffff"
                        glyphText={String(index + 1)}
                      />
                    </AdvancedMarker>
                  ))}
                  {selectedPlace && (
                    <InfoWindow
                      position={selectedPlace.location}
                      onCloseClick={() => setSelectedId(null)}
                    >
                      <div className="max-w-[240px] space-y-1 text-slate-900 p-0.5">
                        <p className="text-xs font-semibold">{selectedPlace.name}</p>
                        {selectedPlace.address && (
                          <p className="text-[11px] text-slate-600">{selectedPlace.address}</p>
                        )}
                        {typeof selectedPlace.rating === 'number' && (
                          <p className="text-[11px] font-mono text-slate-700">
                            Rating: {selectedPlace.rating.toFixed(1)}
                          </p>
                        )}
                        {selectedPlace.googleMapsUri && (
                          <a
                            href={selectedPlace.googleMapsUri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline pt-0.5"
                          >
                            Open in Google Maps
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    </InfoWindow>
                  )}
                </GoogleMap>
              </APIProvider>
            </div>
          )}
        </div>

        {/* Results sidebar */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg panel-surface overflow-hidden flex flex-col max-h-[462px]">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">
              Map Results ({places.length})
            </span>
            {loadingPlaces && <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />}
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {placesError && (
              <div className="p-4 text-xs text-red-700 bg-red-50">{placesError}</div>
            )}
            {!loadingPlaces && !placesError && places.length === 0 && (
              <div className="p-4 text-xs text-slate-500">
                No map results loaded yet. Run a search query above.
              </div>
            )}
            {places.map((p, idx) => (
              <button
                key={p.id}
                onClick={() => setSelectedId(p.id)}
                className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                  selectedId === p.id ? 'bg-blue-50' : 'hover:bg-slate-50'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900">
                    {idx + 1}. {p.name}
                  </span>
                  {typeof p.rating === 'number' && (
                    <span className="text-[11px] font-mono text-slate-600 shrink-0">
                      {p.rating.toFixed(1)}
                    </span>
                  )}
                </div>
                {p.address && (
                  <p className="text-[11px] text-slate-500 mt-1 leading-snug">{p.address}</p>
                )}
                {p.googleMapsUri && (
                  <a
                    href={p.googleMapsUri}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="inline-flex items-center gap-1 text-[11px] text-blue-700 hover:underline mt-1.5"
                  >
                    Directions / Details
                    <ExternalLink className="w-2.5 h-2.5" />
                  </a>
                )}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Gemini Maps Grounding */}
      <div className="bg-white border border-slate-200 rounded-lg panel-surface p-5 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Ask Gemini with Google Maps Grounding
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Queries <span className="font-mono">gemini-helium</span> with <span className="font-mono">google_maps</span> grounding centered near{' '}
            <span className="font-mono">
              {mapCenter.lat.toFixed(3)}, {mapCenter.lng.toFixed(3)}
            </span>
            .
          </p>
        </div>

        <form onSubmit={handleGroundedAsk} className="flex flex-wrap gap-2">
          <input
            type="text"
            value={groundPrompt}
            onChange={(e) => setGroundPrompt(e.target.value)}
            className="flex-1 min-w-[260px] px-3 py-2 rounded-md text-sm border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-blue-600"
          />
          <button
            type="submit"
            disabled={groundLoading}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 cursor-pointer disabled:opacity-50"
          >
            {groundLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Ask with Maps
          </button>
        </form>

        {groundError && (
          <div className="text-xs text-red-700 bg-red-50 border border-red-200 px-3 py-2">
            {groundError}
          </div>
        )}

        {groundAnswer && (
          <div className="border-t border-slate-100 pt-4 space-y-3">
            <SafeMarkdown text={groundAnswer} />
            {groundSources.length > 0 && (
              <div className="pt-2 space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Verified Google Maps Links
                </p>
                <div className="flex flex-wrap gap-2">
                  {groundSources.map((src) => (
                    <a
                      key={src.url}
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-slate-200 bg-slate-50 hover:bg-white hover:border-blue-400 text-blue-700"
                    >
                      <MapPin className="w-3 h-3 shrink-0" />
                      <span>{src.title || src.url}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
