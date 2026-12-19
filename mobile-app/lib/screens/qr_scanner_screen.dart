import 'dart:io';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:permission_handler/permission_handler.dart';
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
  MobileScannerController? _scannerController;
  bool _processing = false;
  bool _permissionGranted = false;
  bool _checkingPermission = true;
  String? _cameraError;

  @override
  void initState() {
    super.initState();
    _requestCameraPermission();
  }

  Future<void> _requestCameraPermission() async {
    setState(() {
      _checkingPermission = true;
      _cameraError = null;
    });

    final status = await Permission.camera.request();
    if (!mounted) return;

    if (!status.isGranted) {
      setState(() {
        _checkingPermission = false;
        _permissionGranted = false;
        _cameraError = status.isPermanentlyDenied
            ? 'Camera permission is permanently denied. Please enable Camera in App Settings.'
            : 'Camera permission is required to scan shop QR codes.';
      });
      return;
    }

    // Create controller ONLY after permission is granted; let MobileScanner auto-start once mounted
    _scannerController?.dispose();
    _scannerController = MobileScannerController(
      detectionSpeed: DetectionSpeed.normal,
      facing: CameraFacing.back,
    );

    setState(() {
      _checkingPermission = false;
      _permissionGranted = true;
    });
  }

  @override
  void dispose() {
    _scannerController?.dispose();
    super.dispose();
  }

  Future<void> _onDetect(BarcodeCapture capture) async {
    if (_processing) return;
    final code = capture.barcodes.firstOrNull?.rawValue;
    if (code == null || code.trim().isEmpty) return;

    setState(() => _processing = true);
    try {
      await _scannerController?.stop();
    } catch (_) {}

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
      try {
        await _scannerController?.start();
      } catch (_) {}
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
      try {
        await _scannerController?.start();
      } catch (_) {}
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
        try {
          await _scannerController?.start();
        } catch (_) {}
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
        actions: [
          if (_permissionGranted && _scannerController != null)
            IconButton(
              icon: const Icon(Icons.flash_on),
              tooltip: 'Toggle Flash',
              onPressed: () => _scannerController?.toggleTorch(),
            ),
        ],
      ),
      body: _checkingPermission
          ? const Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  CircularProgressIndicator(),
                  SizedBox(height: 12),
                  Text('Requesting Camera Permission...'),
                ],
              ),
            )
          : _cameraError != null || !_permissionGranted || _scannerController == null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(Icons.videocam_off,
                            size: 56, color: Colors.red),
                        const SizedBox(height: 16),
                        Text(
                          _cameraError ?? 'Camera not available.',
                          textAlign: TextAlign.center,
                          style: const TextStyle(fontSize: 15),
                        ),
                        const SizedBox(height: 20),
                        FilledButton.icon(
                          onPressed: () async => openAppSettings(),
                          icon: const Icon(Icons.settings),
                          label: const Text('Open App Settings'),
                        ),
                        const SizedBox(height: 10),
                        OutlinedButton(
                          onPressed: _requestCameraPermission,
                          child: const Text('Retry Camera'),
                        ),
                      ],
                    ),
                  ),
                )
              : Stack(
                  children: [
                    MobileScanner(
                      controller: _scannerController!,
                      onDetect: _onDetect,
                      errorBuilder: (context, error, child) {
                        return Center(
                          child: Padding(
                            padding: const EdgeInsets.all(24),
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                const Icon(Icons.error_outline,
                                    size: 48, color: Colors.red),
                                const SizedBox(height: 12),
                                Text(
                                  'Camera Error: ${error.errorCode.name}',
                                  style: const TextStyle(
                                      fontWeight: FontWeight.bold,
                                      fontSize: 16),
                                ),
                                const SizedBox(height: 8),
                                Text(
                                  error.errorDetails?.message ??
                                      'Please allow Camera permission in Settings.',
                                  textAlign: TextAlign.center,
                                ),
                                const SizedBox(height: 16),
                                FilledButton(
                                  onPressed: _requestCameraPermission,
                                  child: const Text('Retry Camera'),
                                ),
                              ],
                            ),
                          ),
                        );
                      },
                    ),
                    // Scan frame overlay
                    Center(
                      child: IgnorePointer(
                        child: Container(
                          width: 240,
                          height: 240,
                          decoration: BoxDecoration(
                            border: Border.all(
                              color: const Color(0xFF10B981),
                              width: 3,
                            ),
                            borderRadius: BorderRadius.circular(18),
                          ),
                        ),
                      ),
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
                                style: TextStyle(
                                    color: Colors.white, fontSize: 15),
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
