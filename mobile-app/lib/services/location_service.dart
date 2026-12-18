import 'package:geolocator/geolocator.dart';

class LocationResult {
  final Position? position;
  final String? error;

  LocationResult({this.position, this.error});
}

class LocationService {
  /// Ensures location permissions are granted and GPS is turned ON.
  /// On Android, Geolocator.getCurrentPosition triggers the system
  /// 1-tap "Turn On Location" dialog automatically when GPS is off.
  static Future<LocationResult> getVerifiedPosition() async {
    LocationPermission permission = await Geolocator.checkPermission();
    if (permission == LocationPermission.denied) {
      permission = await Geolocator.requestPermission();
      if (permission == LocationPermission.denied) {
        return LocationResult(
          error: 'Location permission is required to scan shop QR codes.',
        );
      }
    }

    if (permission == LocationPermission.deniedForever) {
      await Geolocator.openAppSettings();
      return LocationResult(
        error: 'Location permission permanently denied. Please enable it in Settings.',
      );
    }

    final serviceEnabled = await Geolocator.isLocationServiceEnabled();
    if (!serviceEnabled) {
      // On Android, calling getCurrentPosition prompts the Google Play Services
      // "Turn on device location" dialog automatically. If still disabled, open settings.
      try {
        final pos = await Geolocator.getCurrentPosition(
          locationSettings: const LocationSettings(
            accuracy: LocationAccuracy.high,
            timeLimit: Duration(seconds: 12),
          ),
        );
        return LocationResult(position: pos);
      } catch (_) {
        await Geolocator.openLocationSettings();
        return LocationResult(
          error: 'Please turn ON GPS/Location and try scanning again.',
        );
      }
    }

    try {
      final pos = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 15),
        ),
      );
      return LocationResult(position: pos);
    } catch (e) {
      return LocationResult(error: 'Failed to get GPS coordinates: $e');
    }
  }
}
