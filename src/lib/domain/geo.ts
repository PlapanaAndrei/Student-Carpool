import {DomainError} from './types';

export interface Coordinates {
    lat : number;
    lng: number;
}

const EARTH_RADIUS_KM = 6371;

function isBlank(value: unknown): boolean{
    return value === undefined || value === null || value === '';
}

export function parseCoordinates(lat: unknown , lng: unknown): Coordinates | null{
    if (isBlank(lat) && isBlank(lng)) return null;

    const parsed = {lat: Number(lat), lng: Number(lng)};
    const isValid = 
        !isBlank(lat) &&
        !isBlank(lng) &&
        Number.isFinite(parsed.lat) &&
        Number.isFinite(parsed.lng) &&
        Math.abs(parsed.lat) <= 90 &&
        Math.abs(parsed.lng) <= 180;

    if(!isValid) {
        throw new DomainError('INVALID_COORDINATES', 'Latitude and longitude are invalid.');
    }
    return parsed;
}

export function distanceKm(from: Coordinates, to: Coordinates): number {
    const toRadians = (degrees: number) => (degrees * Math.PI)/ 180;
    const dLat = toRadians(to.lat - from.lat);
    const dLng = toRadians(to.lng - from.lng);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRadians(from.lat)) * Math.cos(toRadians(to.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(a));
}