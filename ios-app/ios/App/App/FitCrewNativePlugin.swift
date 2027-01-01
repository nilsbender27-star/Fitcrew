import Capacitor
import HealthKit
import UIKit
import UserNotifications

/// Brücke für die Web-App: Apple Health lesen und Apple-Push anmelden. Gegenstück in src/native.ts.
/// Antwortet nur der FitCrew-Seite selbst, nicht den Login-Seiten von Cloudflare oder Strava,
/// die in derselben Ansicht geöffnet werden.
@objc(FitCrewNativePlugin)
public class FitCrewNativePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "FitCrewNativePlugin"
    public let jsName = "FitCrewNative"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "authorizeHealth", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readHealth", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "registerPush", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "takeOpenUrl", returnType: CAPPluginReturnPromise)
    ]

    private let health = HealthReader()
    private var pushCalls: [CAPPluginCall] = []
    private var openUrl: String?

    override public func load() {
        bridge?.notificationRouter.pushNotificationHandler = self
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(didRegister(_:)), name: .capacitorDidRegisterForRemoteNotifications, object: nil)
        center.addObserver(self, selector: #selector(didFailToRegister(_:)), name: .capacitorDidFailToRegisterForRemoteNotifications, object: nil)
    }

    /// Führt `work` auf dem Hauptthread aus, wenn gerade die FitCrew-Seite geladen ist.
    private func trusted(_ call: CAPPluginCall, _ work: @escaping () -> Void) {
        DispatchQueue.main.async { [weak self] in
            guard let bridge = self?.bridge, let url = bridge.webView?.url, url.scheme == "https",
                  url.host == bridge.config.serverURL.host else {
                call.reject("Von dieser Seite aus nicht erlaubt")
                return
            }
            work()
        }
    }

    // MARK: Apple Health

    @objc func authorizeHealth(_ call: CAPPluginCall) {
        trusted(call) { [health] in
            Task {
                do {
                    try await health.authorize()
                    call.resolve()
                } catch {
                    call.reject("Apple Health: \(error.localizedDescription)")
                }
            }
        }
    }

    @objc func readHealth(_ call: CAPPluginCall) {
        let days = min(max(call.getInt("days") ?? 7, 1), 90)
        trusted(call) { [health] in
            Task {
                do {
                    call.resolve(try await health.read(days: days))
                } catch {
                    call.reject("Apple Health: \(error.localizedDescription)")
                }
            }
        }
    }

    // MARK: Mitteilungen

    @objc func registerPush(_ call: CAPPluginCall) {
        trusted(call) { [weak self] in
            UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { granted, _ in
                DispatchQueue.main.async {
                    guard granted else {
                        call.reject("Mitteilungen sind in den iPhone-Einstellungen ausgeschaltet")
                        return
                    }
                    self?.pushCalls.append(call)
                    UIApplication.shared.registerForRemoteNotifications()
                }
            }
        }
    }

    @objc private func didRegister(_ notification: Notification) {
        guard let token = notification.object as? Data else { return }
        let hex = token.map { String(format: "%02x", $0) }.joined()
        DispatchQueue.main.async { [self] in
            pushCalls.forEach { $0.resolve(["token": hex]) }
            pushCalls.removeAll()
        }
    }

    @objc private func didFailToRegister(_ notification: Notification) {
        let message = (notification.object as? Error)?.localizedDescription ?? "Anmeldung bei Apple fehlgeschlagen"
        DispatchQueue.main.async { [self] in
            pushCalls.forEach { $0.reject("Mitteilungen: \(message)") }
            pushCalls.removeAll()
        }
    }

    /// Adresse der zuletzt angetippten Mitteilung, einmalig. Die Seite fragt beim Start und bei jeder Rückkehr danach.
    @objc func takeOpenUrl(_ call: CAPPluginCall) {
        trusted(call) { [weak self] in
            let url = self?.openUrl
            self?.openUrl = nil
            call.resolve(url.map { ["url": $0] } ?? [:])
        }
    }
}

extension FitCrewNativePlugin: NotificationHandlerProtocol {
    public func willPresent(notification: UNNotification) -> UNNotificationPresentationOptions {
        [.banner, .list, .sound]
    }

    public func didReceive(response: UNNotificationResponse) {
        let url = response.notification.request.content.userInfo["url"] as? String
        DispatchQueue.main.async { [weak self] in
            self?.openUrl = url
            self?.bridge?.triggerWindowJSEvent(eventName: "fitcrewOpen")
        }
    }
}
