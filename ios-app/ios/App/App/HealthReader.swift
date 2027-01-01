import Foundation
import HealthKit

/// Liest Trainings und Tageswerte aus Apple Health, im selben Format wie der Export-Import (src/appleHealth.ts).
/// Schreibt nie etwas nach Health.
final class HealthReader: Sendable {
    private let store = HKHealthStore()

    private enum Failure: LocalizedError {
        case unavailable
        var errorDescription: String? { "auf diesem Gerät nicht verfügbar" }
    }

    private static let workoutTypes: [HKWorkoutActivityType: (String, String)] = [
        .running: ("run", "Lauf"), .walking: ("walk", "Gehen"), .hiking: ("hike", "Wanderung"),
        .cycling: ("ride", "Radfahrt"), .swimming: ("swim", "Schwimmen"),
        .traditionalStrengthTraining: ("strength", "Krafttraining"),
        .functionalStrengthTraining: ("strength", "Funktionelles Training"),
        .highIntensityIntervalTraining: ("other", "HIIT"), .yoga: ("other", "Yoga"), .rowing: ("other", "Rudern"),
        .elliptical: ("other", "Crosstrainer"), .crossTraining: ("other", "Cross-Training")
    ]

    private static let distanceTypes: [HKQuantityTypeIdentifier] = [
        .distanceWalkingRunning, .distanceCycling, .distanceSwimming
    ]

    func authorize() async throws {
        guard HKHealthStore.isHealthDataAvailable() else { throw Failure.unavailable }
        var types: Set<HKObjectType> = [
            HKObjectType.workoutType(), HKCategoryType(.sleepAnalysis), HKQuantityType(.stepCount),
            HKQuantityType(.restingHeartRate), HKQuantityType(.bodyMass), HKQuantityType(.bodyFatPercentage),
            HKQuantityType(.activeEnergyBurned)
        ]
        Self.distanceTypes.forEach { types.insert(HKQuantityType($0)) }
        try await store.requestAuthorization(toShare: [], read: types)
    }

    func read(days: Int) async throws -> [String: Any] {
        guard HKHealthStore.isHealthDataAvailable() else { throw Failure.unavailable }
        let calendar = Calendar.current
        let now = Date()
        let start = calendar.date(byAdding: .day, value: -(days - 1), to: calendar.startOfDay(for: now))!
        let range = HKQuery.predicateForSamples(withStart: start, end: now)

        var perDay: [String: [String: Any]] = [:]
        for (day, value) in try await daily(.stepCount, unit: .count(), options: .cumulativeSum, from: start, to: now) {
            perDay[day, default: ["date": day]]["steps"] = Int(value.rounded())
        }
        let bpm = HKUnit.count().unitDivided(by: .minute())
        for (day, value) in try await daily(.restingHeartRate, unit: bpm, options: .discreteAverage, from: start, to: now) {
            perDay[day, default: ["date": day]]["restingHr"] = Int(value.rounded())
        }
        // Am ersten Tag fehlt der Teil der Nacht vor Mitternacht, deshalb den Schlaf ab dem Vortag lesen
        let sleepStart = calendar.date(byAdding: .day, value: -1, to: start)!
        for (day, seconds) in try await sleep(from: sleepStart, to: now) where day >= Self.day(start) {
            perDay[day, default: ["date": day]]["sleepS"] = Int(seconds)
        }

        var body: [String: [String: Any]] = [:]
        for (day, kg) in try await daily(.bodyMass, unit: .gramUnit(with: .kilo), options: .discreteAverage, from: start, to: now) {
            body[day, default: ["date": day]]["weightKg"] = (kg * 10).rounded() / 10
        }
        for (day, share) in try await daily(.bodyFatPercentage, unit: .percent(), options: .discreteAverage, from: start, to: now) {
            body[day, default: ["date": day]]["bodyFatPct"] = (share * 1000).rounded() / 10
        }

        return [
            "workouts": try await workouts(range),
            "days": Array(perDay.values),
            "body": Array(body.values)
        ]
    }

    // MARK: Abfragen

    private func daily(_ id: HKQuantityTypeIdentifier, unit: HKUnit, options: HKStatisticsOptions, from: Date, to: Date) async throws -> [(String, Double)] {
        let query = HKStatisticsCollectionQueryDescriptor(
            predicate: .quantitySample(type: HKQuantityType(id), predicate: HKQuery.predicateForSamples(withStart: from, end: to)),
            options: options,
            anchorDate: from,
            intervalComponents: DateComponents(day: 1)
        )
        return try await query.result(for: store).statistics().compactMap { stat in
            let quantity = options == .cumulativeSum ? stat.sumQuantity() : stat.averageQuantity()
            return quantity.map { (Self.day(stat.startDate), $0.doubleValue(for: unit)) }
        }
    }

    /// Schlafdauer pro Nacht, gezählt am Tag des Aufwachens. Überlappende Einträge (Uhr und iPhone) zählen nur einmal.
    private func sleep(from: Date, to: Date) async throws -> [String: TimeInterval] {
        let asleep = HKCategoryValueSleepAnalysis.predicateForSamples(equalTo: HKCategoryValueSleepAnalysis.allAsleepValues)
        let predicate = NSCompoundPredicate(andPredicateWithSubpredicates: [HKQuery.predicateForSamples(withStart: from, end: to), asleep])
        let samples = try await HKSampleQueryDescriptor(
            predicates: [.categorySample(type: HKCategoryType(.sleepAnalysis), predicate: predicate)],
            sortDescriptors: [SortDescriptor(\.startDate)]
        ).result(for: store)

        // Zu Blöcken verschmelzen. Liegt weniger als eine Stunde dazwischen, gehört es zur selben Nacht.
        var nights: [(end: Date, covered: TimeInterval)] = []
        for sample in samples {
            if let last = nights.last, sample.startDate.timeIntervalSince(last.end) < 3600 {
                let newPart = max(0, sample.endDate.timeIntervalSince(max(sample.startDate, last.end)))
                nights[nights.count - 1] = (max(last.end, sample.endDate), last.covered + newPart)
            } else {
                nights.append((sample.endDate, sample.endDate.timeIntervalSince(sample.startDate)))
            }
        }
        var out: [String: TimeInterval] = [:]
        for night in nights { out[Self.day(night.end), default: 0] += night.covered }
        return out.mapValues { min($0, 86_400) }
    }

    private func workouts(_ range: NSPredicate) async throws -> [[String: Any]] {
        let found = try await HKSampleQueryDescriptor(
            predicates: [.workout(range)], sortDescriptors: [SortDescriptor(\.startDate)]
        ).result(for: store)
        let iso = ISO8601DateFormatter()
        return found.compactMap { workout in
            // Garmin und Strava haben eigene Anbindungen. Strava-Daten dürfen außerdem nicht über Umwege zu Freunden.
            let source = (workout.sourceRevision.source.bundleIdentifier + " " + workout.sourceRevision.source.name).lowercased()
            if source.contains("garmin") || source.contains("strava") { return nil }
            let (type, title) = Self.workoutTypes[workout.workoutActivityType] ?? ("other", "Training")
            var row: [String: Any] = [
                "start": iso.string(from: workout.startDate), "type": type, "title": title, "durationS": Int(workout.duration)
            ]
            for id in Self.distanceTypes {
                if let meters = workout.statistics(for: HKQuantityType(id))?.sumQuantity()?.doubleValue(for: .meter()), meters > 0 {
                    row["distanceM"] = meters
                    break
                }
            }
            if let kcal = workout.statistics(for: HKQuantityType(.activeEnergyBurned))?.sumQuantity()?.doubleValue(for: .kilocalorie()) {
                row["kcal"] = Int(kcal)
            }
            if let up = workout.metadata?[HKMetadataKeyElevationAscended] as? HKQuantity {
                row["elevationM"] = Int(up.doubleValue(for: .meter()))
            }
            return row
        }
    }

    private static func day(_ date: Date) -> String {
        let p = Calendar(identifier: .gregorian).dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", p.year!, p.month!, p.day!)
    }
}
