/// <reference types="vite/client" />

declare namespace google {
  namespace maps {
    type TravelModeString = 'DRIVING' | 'WALKING' | 'BICYCLING' | 'TRANSIT';

    class Polyline {
      getMap(): unknown;
      setMap(map: unknown): void;
      setOptions(options: {
        strokeColor?: string;
        strokeWeight?: number;
        strokeOpacity?: number;
      }): void;
    }

    namespace routes {
      interface ComputeRoutesRequest {
        origin: { lat: number; lng: number };
        destination: { lat: number; lng: number };
        intermediates?: Array<{ location: { lat: number; lng: number } }>;
        travelMode: TravelModeString;
        fields: string[];
      }

      interface RouteResult {
        createPolylines(): Polyline[];
        viewport?: unknown;
        distanceMeters?: number;
        durationMillis?: number;
      }

      class Route {
        static computeRoutes(request: ComputeRoutesRequest): Promise<{ routes?: RouteResult[] }>;
      }
    }
  }
}
