import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:image_picker/image_picker.dart';
import 'package:intl/intl.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import '../services/location_service.dart';
import '../services/offline_queue_service.dart';
import 'login_screen.dart';
import 'qr_scanner_screen.dart';
import 'rep_tabs_screen.dart';

class HomeScreen extends StatefulWidget {
  final String repId;
  final String repName;
  final String repCode;

  const HomeScreen({
    super.key,
    required this.repId,
    required this.repName,
    required this.repCode,
  });

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  String _checkType = 'check_in';
  int _tabIndex = 0;
  int _pendingOffline = 0;
  List<Map<String, dynamic>> _recentScans = [];
  bool _loadingScans = true;

  bool _gpsEnabled = true;
  String? _avatarUrl;
  Map<String, dynamic>? _activeVisit;
  double? _liveDistanceM;

  StreamSubscription<ServiceStatus>? _gpsServiceSub;
  StreamSubscription<Position>? _positionSub;
  bool _autoCheckoutInFlight = false;

  @override
  void initState() {
    super.initState();
    _initGpsMonitor();
    _refreshAll();
  }

  @override
  void dispose() {
    _gpsServiceSub?.cancel();
    _positionSub?.cancel();
    super.dispose();
  }

  Future<void> _initGpsMonitor() async {
    final prefs = await SharedPreferences.getInstance();
    final savedAvatar = prefs.getString('rep_avatar_url');
    if (mounted && savedAvatar != null) {
      setState(() => _avatarUrl = savedAvatar);
    }

    final enabled = await Geolocator.isLocationServiceEnabled();
    if (mounted) setState(() => _gpsEnabled = enabled);

    _gpsServiceSub = Geolocator.getServiceStatusStream().listen((status) {
      final isOn = status == ServiceStatus.enabled;
      if (mounted) setState(() => _gpsEnabled = isOn);
      if (!isOn) {
        LocationService.getVerifiedPosition();
      }
    });
  }

  void _start25mExitWatcher() {
    _positionSub?.cancel();
    _autoCheckoutInFlight = false;
    if (_activeVisit == null) return;

    final LocationSettings locationSettings;
    if (Platform.isAndroid) {
      locationSettings = AndroidSettings(
        accuracy: LocationAccuracy.high,
        distanceFilter: 5,
        intervalDuration: const Duration(seconds: 5),
        foregroundNotificationConfig: const ForegroundNotificationConfig(
          notificationTitle: 'FieldTrack Active Shop Visit',
          notificationText: 'Monitoring 25m shop geofence in background',
          enableWakeLock: true,
        ),
      );
    } else if (Platform.isIOS) {
      locationSettings = AppleSettings(
        accuracy: LocationAccuracy.high,
        activityType: ActivityType.other,
        distanceFilter: 5,
        pauseLocationUpdatesAutomatically: false,
        showBackgroundLocationIndicator: true,
        allowBackgroundLocationUpdates: true,
      );
    } else {
      locationSettings = const LocationSettings(
        accuracy: LocationAccuracy.high,
        distanceFilter: 5,
      );
    }

    _positionSub = Geolocator.getPositionStream(
      locationSettings: locationSettings,
    ).listen((pos) async {
      final visit = _activeVisit;
      if (visit == null || _autoCheckoutInFlight) return;

      final anchorLat = (visit['anchor_lat'] as num).toDouble();
      final anchorLng = (visit['anchor_lng'] as num).toDouble();
      final radiusM = (visit['radius_m'] as num?)?.toDouble() ?? 25.0;

      final dist = Geolocator.distanceBetween(
        anchorLat,
        anchorLng,
        pos.latitude,
        pos.longitude,
      );

      if (mounted) setState(() => _liveDistanceM = dist);

      if (dist > radiusM) {
        _autoCheckoutInFlight = true;
        _positionSub?.cancel();

        final payload = {
          'p_qr_token': visit['qr_token'],
          'p_rep_id': widget.repId,
          'p_latitude': pos.latitude,
          'p_longitude': pos.longitude,
          'p_accuracy_m': pos.accuracy,
          'p_is_mock_location': pos.isMocked,
          'p_check_type': 'check_out',
          'p_device_info': Platform.operatingSystem,
          'p_notes': 'Auto exited shop (${dist.round()}m > ${radiusM.round()}m)',
        };

        try {
          await Supabase.instance.client.rpc('record_qr_scan', params: payload);
        } catch (_) {
          await OfflineQueueService.enqueueScan({
            ...payload,
            'p_offline_recorded_at': DateTime.now().toUtc().toIso8601String(),
          });
        }

        if (!mounted) return;
        final shopName = visit['shop_name'];
        setState(() {
          _activeVisit = null;
          _liveDistanceM = null;
        });

        await showDialog(
          context: context,
          builder: (ctx) => AlertDialog(
            title: const Row(
              children: [
                Icon(Icons.exit_to_app, color: Colors.orange),
                SizedBox(width: 8),
                Expanded(child: Text('Exited Shop (Auto Check-Out)')),
              ],
            ),
            content: Text(
              'You moved ${dist.round()}m away from $shopName (limit ${radiusM.round()}m). Auto Check-Out was recorded.',
            ),
            actions: [
              FilledButton(
                onPressed: () => Navigator.of(ctx).pop(),
                child: const Text('OK'),
              ),
            ],
          ),
        );
        _refreshAll();
      }
    });
  }

  Future<void> _refreshAll() async {
    final pending = await OfflineQueueService.pendingCount();
    if (pending > 0) {
      await OfflineQueueService.syncPendingScans();
    }
    final remaining = await OfflineQueueService.pendingCount();

    try {
      final data = await Supabase.instance.client
          .from('scans')
          .select('*, dealers(shop_name, dealer_code)')
          .eq('rep_id', widget.repId)
          .order('scanned_at', ascending: false)
          .limit(15);

      if (mounted) {
        setState(() {
          _pendingOffline = remaining;
          _recentScans = List<Map<String, dynamic>>.from(data);
          _loadingScans = false;
        });
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          _pendingOffline = remaining;
          _loadingScans = false;
        });
      }
    }
  }

  Future<void> _openScanner() async {
    if (!_gpsEnabled) {
      await LocationService.getVerifiedPosition();
      final enabled = await Geolocator.isLocationServiceEnabled();
      if (mounted) setState(() => _gpsEnabled = enabled);
      if (!enabled) return;
    }

    final result = await Navigator.of(context).push<Map<String, dynamic>>(
      MaterialPageRoute(
        builder: (_) => QrScannerScreen(
          repId: widget.repId,
          checkType: _checkType,
        ),
      ),
    );

    if (result != null && mounted) {
      if (result['check_type'] == 'check_in') {
        // Switching to a new shop replaces the active visit & starts 25m watch for the new shop
        setState(() {
          _activeVisit = result;
          _liveDistanceM = 0;
        });
        _start25mExitWatcher();
      } else {
        _positionSub?.cancel();
        setState(() {
          _activeVisit = null;
          _liveDistanceM = null;
        });
      }
    }
    _refreshAll();
  }

  Future<void> _takeSelfie() async {
    final picker = ImagePicker();
    final photo = await picker.pickImage(
      source: ImageSource.camera,
      preferredCameraDevice: CameraDevice.front,
      maxWidth: 200,
      maxHeight: 200,
      imageQuality: 55,
    );
    if (photo == null) return;

    final bytes = await photo.readAsBytes();
    final dataUrl = 'data:image/jpeg;base64,${base64Encode(bytes)}';

    try {
      await Supabase.instance.client
          .from('reps')
          .update({'avatar_url': dataUrl}).eq('id', widget.repId);

      final prefs = await SharedPreferences.getInstance();
      await prefs.setString('rep_avatar_url', dataUrl);

      if (mounted) {
        setState(() => _avatarUrl = dataUrl);
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Selfie updated! It now appears on the Live Map.'),
          ),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Failed to upload selfie: $e')),
        );
      }
    }
  }

  Future<void> _logout() async {
    _positionSub?.cancel();
    _gpsServiceSub?.cancel();
    final prefs = await SharedPreferences.getInstance();
    await prefs.clear();
    if (!mounted) return;
    Navigator.of(context).pushReplacement(
      MaterialPageRoute(builder: (_) => const LoginScreen()),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      appBar: AppBar(
        backgroundColor: const Color(0xFF0F172A),
        foregroundColor: Colors.white,
        title: Row(
          children: [
            GestureDetector(
              onTap: _takeSelfie,
              child: CircleAvatar(
                radius: 18,
                backgroundColor: const Color(0xFF334155),
                backgroundImage: _avatarUrl != null &&
                        _avatarUrl!.startsWith('data:image')
                    ? MemoryImage(base64Decode(_avatarUrl!.split(',').last))
                    : null,
                child: _avatarUrl == null
                    ? const Icon(Icons.camera_alt,
                        size: 18, color: Colors.greenAccent)
                    : null,
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(widget.repName,
                      style: const TextStyle(fontSize: 15),
                      overflow: TextOverflow.ellipsis),
                  Text(
                    'ETF: ${widget.repCode} • ${_gpsEnabled ? "GPS ON" : "GPS OFF"}',
                    style: TextStyle(
                      fontSize: 11,
                      color:
                          _gpsEnabled ? Colors.greenAccent : Colors.redAccent,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
        actions: [
          IconButton(
            onPressed: _refreshAll,
            icon: const Icon(Icons.refresh),
            tooltip: 'Refresh',
          ),
          IconButton(
            onPressed: _logout,
            icon: const Icon(Icons.logout),
            tooltip: 'Logout',
          ),
        ],
      ),
      body: _tabIndex == 1
          ? BeatsTab(repId: widget.repId)
          : _tabIndex == 2
              ? OrdersTab(repId: widget.repId)
              : _tabIndex == 3
                  ? MoreTab(repId: widget.repId)
                  : RefreshIndicator(
        onRefresh: _refreshAll,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            if (!_gpsEnabled)
              Container(
                margin: const EdgeInsets.only(bottom: 12),
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: Colors.red.shade600,
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Row(
                  children: [
                    const Icon(Icons.location_off, color: Colors.white),
                    const SizedBox(width: 10),
                    const Expanded(
                      child: Text(
                        'GPS is OFF! Turn ON Location to continue.',
                        style: TextStyle(
                          color: Colors.white,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                    ),
                    TextButton(
                      onPressed: () => LocationService.getVerifiedPosition(),
                      child: const Text(
                        'TURN ON',
                        style: TextStyle(color: Colors.white),
                      ),
                    ),
                  ],
                ),
              ),

            if (_activeVisit != null)
              Container(
                margin: const EdgeInsets.only(bottom: 12),
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: Colors.blue.shade50,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: Colors.blue.shade200),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Text(
                          'ACTIVE SHOP VISIT',
                          style: TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.bold,
                            color: Colors.blue,
                          ),
                        ),
                        Text(
                          '${(_liveDistanceM ?? 0).round()}m / ${_activeVisit!['radius_m'] ?? 25}m',
                          style: const TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(
                      '${_activeVisit!['shop_name']}',
                      style: const TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                    const SizedBox(height: 2),
                    const Text(
                      'Moving >25m away or scanning another shop will auto check-out.',
                      style: TextStyle(fontSize: 11, color: Color(0xFF475569)),
                    ),
                  ],
                ),
              ),

            if (_pendingOffline > 0)
              Container(
                margin: const EdgeInsets.only(bottom: 12),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: Colors.amber.shade50,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: Colors.amber.shade300),
                ),
                child: Row(
                  children: [
                    const Icon(Icons.cloud_off, color: Colors.amber),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        '$_pendingOffline offline scan(s) waiting to sync.',
                        style: const TextStyle(fontSize: 13),
                      ),
                    ),
                    TextButton(
                      onPressed: _refreshAll,
                      child: const Text('Sync Now'),
                    ),
                  ],
                ),
              ),

            Container(
              padding: const EdgeInsets.all(20),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: const Color(0xFFE2E8F0)),
              ),
              child: Column(
                children: [
                  SegmentedButton<String>(
                    segments: const [
                      ButtonSegment(
                        value: 'check_in',
                        label: Text('Shop Check-In'),
                        icon: Icon(Icons.login),
                      ),
                      ButtonSegment(
                        value: 'check_out',
                        label: Text('Shop Check-Out'),
                        icon: Icon(Icons.logout),
                      ),
                    ],
                    selected: {_checkType},
                    onSelectionChanged: (val) {
                      setState(() => _checkType = val.first);
                    },
                  ),
                  const SizedBox(height: 20),
                  SizedBox(
                    width: double.infinity,
                    height: 60,
                    child: FilledButton.icon(
                      onPressed: _gpsEnabled ? _openScanner : null,
                      icon: const Icon(Icons.qr_code_scanner, size: 28),
                      label: const Text(
                        'SCAN SHOP QR CODE',
                        style: TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                      style: FilledButton.styleFrom(
                        backgroundColor: const Color(0xFF059669),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(14),
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(height: 10),
                  const Text(
                    'Works Online & Offline • 25m Auto Check-Out Enabled',
                    style: TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                  ),
                ],
              ),
            ),

            const SizedBox(height: 20),
            const Text(
              'Recent Shop Visits',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 10),

            if (_loadingScans)
              const Center(child: CircularProgressIndicator())
            else if (_recentScans.isEmpty)
              const Padding(
                padding: EdgeInsets.all(24),
                child: Center(
                  child: Text(
                    'No shop scans yet today.',
                    style: TextStyle(color: Color(0xFF64748B)),
                  ),
                ),
              )
            else
              ..._recentScans.map((scan) {
                final dealer = scan['dealers'] as Map<String, dynamic>?;
                final scannedAt = DateTime.parse(scan['scanned_at']).toLocal();
                final formatted = DateFormat('MMM d, h:mm a').format(scannedAt);
                final within = scan['is_within_geofence'] == true;

                return Card(
                  elevation: 0,
                  margin: const EdgeInsets.only(bottom: 8),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                    side: const BorderSide(color: Color(0xFFE2E8F0)),
                  ),
                  child: ListTile(
                    leading: CircleAvatar(
                      backgroundColor: within
                          ? const Color(0xFFD1FAE5)
                          : const Color(0xFFFEF3C7),
                      child: Icon(
                        within ? Icons.check_circle : Icons.warning_amber,
                        color: within
                            ? const Color(0xFF059669)
                            : const Color(0xFFD97706),
                      ),
                    ),
                    title: Text(
                      dealer?['shop_name'] ?? 'Shop',
                      style: const TextStyle(fontWeight: FontWeight.w600),
                    ),
                    subtitle: Text(
                      '${dealer?['dealer_code'] ?? ''} • $formatted',
                      style: const TextStyle(fontSize: 12),
                    ),
                    trailing: Text(
                      scan['check_type'] == 'check_in' ? 'IN' : 'OUT',
                      style: const TextStyle(
                        fontWeight: FontWeight.bold,
                        fontSize: 12,
                      ),
                    ),
                  ),
                );
              }),
          ],
        ),
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tabIndex,
        onDestinationSelected: (i) => setState(() => _tabIndex = i),
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.qr_code_scanner),
            label: 'Scan',
          ),
          NavigationDestination(
            icon: Icon(Icons.route),
            label: 'Beats',
          ),
          NavigationDestination(
            icon: Icon(Icons.shopping_cart),
            label: 'Order/Pay',
          ),
          NavigationDestination(
            icon: Icon(Icons.dashboard_customize),
            label: 'More',
          ),
        ],
      ),
    );
  }
}
