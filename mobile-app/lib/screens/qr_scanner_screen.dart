import 'dart:io';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import '../services/location_service.dart';
import '../services/offline_queue_service.dart';

class QrScannerScreen extends StatefulWidget {
  final String repId;
  final String checkType;

  const QrScannerScreen({
    super.key,
    required this.repId,
    required this.checkType,
  });

  @override
  State<QrScannerScreen> createState() => _QrScannerScreenState();
}

class _QrScannerScreenState extends State<QrScannerScreen> {
  final MobileScannerController _scannerController = MobileScannerController();
  bool _processing = false;

  @override
  void dispose() {
    _scannerController.dispose();
    super.dispose();
  }

  Future<void> _onDetect(BarcodeCapture capture) async {
    if (_processing) return;
    final code = capture.barcodes.firstOrNull?.rawValue;
    if (code == null || code.trim().isEmpty) return;

    setState(() => _processing = true);
    await _scannerController.stop();

    // 1. Automatically ensure GPS is ON and get high-accuracy location
    final locResult = await LocationService.getVerifiedPosition();
    if (locResult.position == null) {
      if (!mounted) return;
      await _showDialog(
        title: 'Location Required',
        message: locResult.error ?? 'Could not get GPS location.',
        isError: true,
      );
      setState(() => _processing = false);
      await _scannerController.start();
      return;
    }

    final pos = locResult.position!;

    // 2. Check for Fake / Mock GPS
    if (pos.isMocked) {
      if (!mounted) return;
      await _showDialog(
        title: 'Fake GPS Detected',
        message:
            'Mock location apps are not allowed. Please disable Mock GPS and scan again.',
        isError: true,
      );
      setState(() => _processing = false);
      await _scannerController.start();
      return;
    }

    final payload = {
      'p_qr_token': code.trim(),
      'p_rep_id': widget.repId,
      'p_latitude': pos.latitude,
      'p_longitude': pos.longitude,
      'p_accuracy_m': pos.accuracy,
      'p_is_mock_location': pos.isMocked,
      'p_check_type': widget.checkType,
      'p_device_info': Platform.operatingSystem,
    };

    try {
      // 3. Send to Supabase RPC (Server records exact timestamp & dealer name)
      final res = await Supabase.instance.client
          .rpc('record_qr_scan', params: payload);

      if (!mounted) return;
      final serverTime = DateTime.parse(res['scanned_at']).toLocal();
      final timeStr = DateFormat('yyyy-MM-dd  h:mm:ss a').format(serverTime);
      final dist = res['distance_m'];
      final within = res['is_within_geofence'] == true;

      await _showDialog(
        title: 'Scan Verified!',
        message:
            'Shop: ${res['shop_name']}\n'
            'Dealer Code: ${res['dealer_code']}\n'
            'Time: $timeStr\n'
            'Distance: ${dist != null ? '${(dist as num).round()} m' : 'N/A'}\n'
            'Status: ${within ? 'Within Geofence ✅' : 'Out of Range ⚠️'}',
        isError: false,
      );
      if (mounted) {
        Navigator.of(context).pop({
          'shop_name': res['shop_name'],
          'dealer_code': res['dealer_code'],
          'qr_token': res['qr_token'] ?? code.trim(),
          'anchor_lat': res['shop_latitude'] ?? pos.latitude,
          'anchor_lng': res['shop_longitude'] ?? pos.longitude,
          'radius_m': res['geofence_radius_m'] ?? 25,
          'check_type': widget.checkType,
        });
      }
    } catch (e) {
      // If offline / network error, save to offline queue
      if (e.toString().contains('SocketException') ||
          e.toString().contains('Failed host lookup')) {
        await OfflineQueueService.enqueueScan({
          ...payload,
          'p_offline_recorded_at': DateTime.now().toUtc().toIso8601String(),
        });
        if (!mounted) return;
        await _showDialog(
          title: 'Saved Offline',
          message:
              'No internet connection. Your QR scan & GPS location were saved and will sync automatically when signal returns.',
          isError: false,
        );
        if (mounted) {
          Navigator.of(context).pop({
            'shop_name': code.trim(),
            'dealer_code': 'OFFLINE',
            'qr_token': code.trim(),
            'anchor_lat': pos.latitude,
            'anchor_lng': pos.longitude,
            'radius_m': 25,
            'check_type': widget.checkType,
            'offline': true,
          });
        }
      } else {
        if (!mounted) return;
        await _showDialog(
          title: 'Scan Failed',
          message: e.toString(),
          isError: true,
        );
        setState(() => _processing = false);
        await _scannerController.start();
      }
    }
  }

  Future<void> _showDialog({
    required String title,
    required String message,
    required bool isError,
  }) {
    return showDialog(
      context: context,
      barrierDismissible: false,
      builder: (ctx) => AlertDialog(
        title: Row(
          children: [
            Icon(
              isError ? Icons.error_outline : Icons.check_circle,
              color: isError ? Colors.red : const Color(0xFF059669),
            ),
            const SizedBox(width: 8),
            Expanded(child: Text(title)),
          ],
        ),
        content: Text(message),
        actions: [
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('OK'),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Scan Shop QR Code'),
        backgroundColor: const Color(0xFF0F172A),
        foregroundColor: Colors.white,
      ),
      body: Stack(
        children: [
          MobileScanner(
            controller: _scannerController,
            onDetect: _onDetect,
          ),
          if (_processing)
            Container(
              color: Colors.black54,
              child: const Center(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    CircularProgressIndicator(color: Colors.white),
                    SizedBox(height: 16),
                    Text(
                      'Getting GPS & Verifying Shop...',
                      style: TextStyle(color: Colors.white, fontSize: 15),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}
