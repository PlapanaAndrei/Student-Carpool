export interface CostEstimateInput {
	distanceKm: number;
	fuelLPer100Km: number;
	fuelPriceRon: number;
	seats: number;
}

export interface CostEstimateResult {
	totalFuelCostRon: number;
	/** Fuel cost divided among driver + all passengers (seats + 1) */
	suggestedPerSeatRon: number;
	/** Fuel cost divided only among paying passengers (seats) */
	passengersOnlyPerSeatRon: number;
}

export function estimateCostPerPassenger(input: CostEstimateInput): CostEstimateResult | null {
	const { distanceKm, fuelLPer100Km, fuelPriceRon, seats } = input;
	if (
		!Number.isFinite(distanceKm) ||
		!Number.isFinite(fuelLPer100Km) ||
		!Number.isFinite(fuelPriceRon) ||
		!Number.isFinite(seats) ||
		distanceKm <= 0 ||
		fuelLPer100Km <= 0 ||
		fuelPriceRon <= 0 ||
		seats < 1
	) {
		return null;
	}
	const totalFuelCost = (distanceKm / 100) * fuelLPer100Km * fuelPriceRon;
	const occupants = Math.floor(seats) + 1; // driver + passengers
	return {
		totalFuelCostRon: Math.round(totalFuelCost),
		suggestedPerSeatRon: Math.max(1, Math.round(totalFuelCost / occupants)),
		passengersOnlyPerSeatRon: Math.max(1, Math.round(totalFuelCost / Math.floor(seats)))
	};
}
