import Capacitor

class OjtBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginType(OjtWidgetPlugin.self)
    }
}
