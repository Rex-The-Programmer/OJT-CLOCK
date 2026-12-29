import SwiftUI
import WidgetKit

private struct OjtSummaryEntry: TimelineEntry {
    let date: Date
    let remaining: String
    let finish: String
}

private struct OjtSummaryProvider: TimelineProvider {
    private func entry(at date: Date) -> OjtSummaryEntry {
        let shared = UserDefaults(suiteName: "group.com.ojtclock.mobile")
        return OjtSummaryEntry(
            date: date,
            remaining: shared?.string(forKey: "remaining") ?? "Open OJT Clock",
            finish: shared?.string(forKey: "finish") ?? "Not available yet"
        )
    }

    func placeholder(in context: Context) -> OjtSummaryEntry {
        OjtSummaryEntry(date: .now, remaining: "486h 00m", finish: "Not available yet")
    }

    func getSnapshot(in context: Context, completion: @escaping (OjtSummaryEntry) -> Void) {
        completion(entry(at: .now))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<OjtSummaryEntry>) -> Void) {
        completion(Timeline(entries: [entry(at: .now)], policy: .after(.now.addingTimeInterval(30 * 60))))
    }
}

private struct OjtSummaryView: View {
    let entry: OjtSummaryEntry

    private var content: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Remaining hours")
                .font(.caption)
                .foregroundStyle(.secondary)
            Text(entry.remaining)
                .font(.title2.bold())
                .lineLimit(1)
                .minimumScaleFactor(0.7)
            Spacer(minLength: 2)
            Text("Expected to finish")
                .font(.caption)
                .foregroundStyle(.secondary)
            Text(entry.finish)
                .font(.headline)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
        .padding()
    }

    var body: some View {
        if #available(iOSApplicationExtension 17.0, *) {
            content.containerBackground(.fill.tertiary, for: .widget)
        } else {
            content.background(Color(.secondarySystemBackground))
        }
    }
}

@main
struct OjtSummaryWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(
            kind: "OjtSummaryWidget",
            provider: OjtSummaryProvider()
        ) { entry in
            OjtSummaryView(entry: entry)
        }
        .configurationDisplayName("OJT summary")
        .description("Remaining OJT hours and expected finish date.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}
