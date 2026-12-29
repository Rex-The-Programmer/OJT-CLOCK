import Capacitor
import WidgetKit

@objc(OjtWidgetPlugin)
public class OjtWidgetPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "OjtWidgetPlugin"
    public let jsName = "OjtWidget"
    public let pluginMethods = [
        CAPPluginMethod(name: "updateSummary", returnType: CAPPluginReturnPromise)
    ]

    @objc func updateSummary(_ call: CAPPluginCall) {
        guard
            let remaining = call.getString("remaining"),
            let finish = call.getString("finish"),
            let shared = UserDefaults(suiteName: "group.com.ojtclock.mobile")
        else {
            call.reject("Remaining hours and expected finish are required.")
            return
        }

        shared.set(remaining, forKey: "remaining")
        shared.set(finish, forKey: "finish")
        WidgetCenter.shared.reloadAllTimelines()
        call.resolve()
    }
}
