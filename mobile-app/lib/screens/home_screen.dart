import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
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
  bool _showScanHome = true;
  int _pendingOffline = 0;
  List<Map<String, dynamic>> _recentScans = [];
  List<Map<String, dynamic>> _notices = [];
  List<Map<String, dynamic>> _todayBeats = [];
  final Set<String> _nearbyNotified = {};
  bool _loadingScans = true;

  bool _gpsEnabled = true;
  bool _dutyActive = false;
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

    try {
      final locRow = await Supabase.instance.client
          .from('rep_locations')
          .select('is_on_duty')
          .eq('rep_id', widget.repId)
          .maybeSingle();
      if (mounted && locRow != null && locRow['is_on_duty'] == true) {
        setState(() => _dutyActive = true);
        _startBackgroundLocationWatcher();
      }
    } catch (_) {}

    _gpsServiceSub = Geolocator.getServiceStatusStream().listen((status) async {
      final isOn = status == ServiceStatus.enabled;
      if (mounted) setState(() => _gpsEnabled = isOn);
      try {
        await Supabase.instance.client
            .from('rep_locations')
            .update({'gps_enabled': isOn, 'updated_at': DateTime.now().toUtc().toIso8601String()})
            .eq('rep_id', widget.repId);
      } catch (_) {}
      if (!isOn) {
        LocationService.getVerifiedPosition();
      }
    });
  }

  LocationSettings _buildBackgroundSettings() {
    if (Platform.isAndroid) {
      return AndroidSettings(
        accuracy: LocationAccuracy.high,
        distanceFilter: 25, // Battery optimized
        intervalDuration: const Duration(seconds: 30),
        foregroundNotificationConfig: const ForegroundNotificationConfig(
          notificationTitle: 'RouteForce Active Duty',
          notificationText: 'Monitoring 20m shop geofence & proximity alerts',
          enableWakeLock: true,
        ),
      );
    } else if (Platform.isIOS) {
      return AppleSettings(
        accuracy: LocationAccuracy.high,
        activityType: ActivityType.other,
        distanceFilter: 25,
        pauseLocationUpdatesAutomatically: false,
        showBackgroundLocationIndicator: true,
        allowBackgroundLocationUpdates: true,
      );
    }
    return const LocationSettings(
      accuracy: LocationAccuracy.high,
      distanceFilter: 25,
    );
  }

  void _startBackgroundLocationWatcher() {
    _positionSub?.cancel();
    _autoCheckoutInFlight = false;

    _positionSub = Geolocator.getPositionStream(
      locationSettings: _buildBackgroundSettings(),
    ).listen((pos) async {
      // Continuously stream live GPS location to Admin Map while On Duty
      if (_dutyActive) {
        try {
          await Supabase.instance.client.from('rep_locations').upsert({
            'rep_id': widget.repId,
            'latitude': pos.latitude,
            'longitude': pos.longitude,
            'accuracy_m': pos.accuracy,
            'is_on_duty': true,
            'is_mock_location': pos.isMocked,
            'updated_at': DateTime.now().toUtc().toIso8601String(),
          });
        } catch (_) {}
      }

      // 1. 10m Shop Proximity Vibration Alert
      if (_activeVisit == null) {
        for (final b in _todayBeats) {
          final d = b['dealers'] as Map<String, dynamic>?;
          final dLat = (d?['latitude'] as num?)?.toDouble();
          final dLng = (d?['longitude'] as num?)?.toDouble();
          final dealerId = b['dealer_id'] as String?;
          if (dLat == null || dLng == null || dealerId == null) continue;

          final distToShop = Geolocator.distanceBetween(
            dLat,
            dLng,
            pos.latitude,
            pos.longitude,
          );
          if (distToShop <= 10 && !_nearbyNotified.contains(dealerId)) {
            _nearbyNotified.add(dealerId);
            HapticFeedback.vibrate();
            if (mounted) {
              ScaffoldMessenger.of(context).showSnackBar(
                SnackBar(
                  backgroundColor: const Color(0xFF059669),
                  content: Text(
                    'Near ${d?['shop_name'] ?? 'Shop'} (${distToShop.round()}m) — Scan QR to Check-In!',
                  ),
                ),
              );
            }
          }
        }
        return;
      }

      // 2. 20m Auto-Exit Watcher
      final visit = _activeVisit;
      if (visit == null || _autoCheckoutInFlight) return;

      final anchorLat = (visit['anchor_lat'] as num).toDouble();
      final anchorLng = (visit['anchor_lng'] as num).toDouble();
      final radiusM = (visit['radius_m'] as num?)?.toDouble() ?? 20.0;

      final dist = Geolocator.distanceBetween(
        anchorLat,
        anchorLng,
        pos.latitude,
        pos.longitude,
      );

      if (mounted) setState(() => _liveDistanceM = dist);

      if (dist > radiusM) {
        _autoCheckoutInFlight = true;
        HapticFeedback.vibrate();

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
                Expanded(child: Text('Exited Shop (20m Auto Check-Out)')),
              ],
            ),
            content: Text(
              'You moved ${dist.round()}m away from $shopName (limit ${radiusM.round()}m). Auto Check-Out recorded.',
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
    final today = DateFormat('yyyy-MM-dd').format(DateTime.now());

    try {
      final scansData = await Supabase.instance.client
          .from('scans')
          .select('*, dealers(shop_name, dealer_code)')
          .eq('rep_id', widget.repId)
          .order('scanned_at', ascending: false)
          .limit(15);

      final beatsData = await Supabase.instance.client
          .from('beat_plans')
          .select('*, dealers(shop_name, latitude, longitude)')
          .eq('rep_id', widget.repId)
          .eq('plan_date', today);

      final leavesData = await Supabase.instance.client
          .from('leaves')
          .select('leave_date, status')
          .eq('rep_id', widget.repId)
          .order('created_at', ascending: false)
          .limit(2);

      final expData = await Supabase.instance.client
          .from('expenses')
          .select('category, amount, status')
          .eq('rep_id', widget.repId)
          .order('created_at', ascending: false)
          .limit(2);

      final dlData = await Supabase.instance.client
          .from('dealers')
          .select('shop_name, approval_status')
          .eq('created_by_rep_id', widget.repId)
          .order('created_at', ascending: false)
          .limit(2);

      final notices = <Map<String, dynamic>>[];
      for (final l in (leavesData as List)) {
        notices.add({
          'label': 'Leave (${l['leave_date']}): ${l['status'].toString().toUpperCase()}',
          'status': l['status'],
        });
      }
      for (final ex in (expData as List)) {
        notices.add({
          'label':
              'Expense (${ex['category']} Rs.${ex['amount']}): ${ex['status'].toString().toUpperCase()}',
          'status': ex['status'],
        });
      }
      for (final d in (dlData as List)) {
        notices.add({
          'label':
              'Dealer "${d['shop_name']}": ${(d['approval_status'] ?? 'pending').toString().toUpperCase()}',
          'status': d['approval_status'] ?? 'pending',
        });
      }

      if (mounted) {
        setState(() {
          _pendingOffline = remaining;
          _recentScans = List<Map<String, dynamic>>.from(scansData);
          _todayBeats = List<Map<String, dynamic>>.from(beatsData);
          _notices = notices;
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

  Future<void> _markAttendance(String action) async {
    final loc = await LocationService.getVerifiedPosition();
    if (loc.position == null) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(loc.error ?? 'Turn ON GPS for attendance.')),
      );
      return;
    }

    try {
      final isEarlyEnd = action == 'end_day' && DateTime.now().hour < 19;
      await Supabase.instance.client.from('attendance').insert({
        'rep_id': widget.repId,
        'action': action,
        'latitude': loc.position!.latitude,
        'longitude': loc.position!.longitude,
        'notes': isEarlyEnd ? 'Early Off-Duty (Before 7:00 PM)' : null,
      });

      final isOnDuty = action == 'start_day';
      await Supabase.instance.client.from('rep_locations').upsert({
        'rep_id': widget.repId,
        'latitude': loc.position!.latitude,
        'longitude': loc.position!.longitude,
        'accuracy_m': loc.position!.accuracy,
        'is_on_duty': isOnDuty,
        'is_mock_location': loc.position!.isMocked,
        'updated_at': DateTime.now().toUtc().toIso8601String(),
      });

      if (isOnDuty) {
        setState(() => _dutyActive = true);
        _startBackgroundLocationWatcher();
      } else {
        _positionSub?.cancel();
        setState(() => _dutyActive = false);
      }

      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              action == 'start_day'
                  ? 'Duty Started! Background tracking ON ✅'
                  : 'Duty Ended! Background tracking stopped.',
            ),
          ),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Attendance error: $e')),
        );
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
        setState(() {
          _activeVisit = result;
          _liveDistanceM = 0;
        });
        _startBackgroundLocationWatcher();
      } else {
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
          const SnackBar(content: Text('Selfie updated on RouteForce Map!')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Selfie error: $e')),
        );
      }
    }
  }

  Future<void> _logout() async {
    _positionSub?.cancel();
    _gpsServiceSub?.cancel();
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove('rep_id');
    if (!mounted) return;
    Navigator.of(context).pushReplacement(
      MaterialPageRoute(builder: (_) => const LoginScreen()),
    );
  }

  Widget _tile(
    String title,
    String subtitle,
    IconData icon,
    Color color,
    int targetTab,
  ) {
    final active = _tabIndex == targetTab;
    return InkWell(
      onTap: () => setState(() => _tabIndex = targetTab),
      borderRadius: BorderRadius.circular(14),
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: active ? color : Colors.white,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(
              color: active ? color : const Color(0xFFE2E8F0)),
        ),
        child: Row(
          children: [
            Icon(icon, color: active ? Colors.white : color, size: 24),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: TextStyle(
                      fontWeight: FontWeight.bold,
                      fontSize: 13,
                      color: active ? Colors.white : const Color(0xFF0F172A),
                    ),
                  ),
                  Text(
                    subtitle,
                    style: TextStyle(
                      fontSize: 10,
                      color: active ? Colors.white70 : const Color(0xFF64748B),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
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
                        size: 18, color: Color(0xFFF59E0B))
                    : null,
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Flexible(
                        child: Text(widget.repName,
                            style: const TextStyle(fontSize: 15),
                            overflow: TextOverflow.ellipsis),
                      ),
                      const SizedBox(width: 6),
                      Container(
                        padding: const EdgeInsets.symmetric(
                            horizontal: 7, vertical: 2),
                        decoration: BoxDecoration(
                          color: _dutyActive
                              ? const Color(0xFF059669)
                              : const Color(0xFFDC2626),
                          borderRadius: BorderRadius.circular(999),
                        ),
                        child: Text(
                          _dutyActive ? 'ONLINE' : 'OFFLINE',
                          style: const TextStyle(
                            fontSize: 10,
                            fontWeight: FontWeight.bold,
                            color: Colors.white,
                          ),
                        ),
                      ),
                    ],
                  ),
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
            onPressed: () => setState(() => _showScanHome = true),
            icon: const Icon(Icons.qr_code_scanner),
            tooltip: 'QR Scan Home',
          ),
          IconButton(
            onPressed: _refreshAll,
            icon: const Icon(Icons.refresh),
          ),
          IconButton(
            onPressed: _logout,
            icon: const Icon(Icons.logout),
          ),
        ],
      ),
      body: Column(
        children: [
          // DAILY ATTENDANCE AT THE VERY TOP
          Container(
            color: Colors.white,
            padding: const EdgeInsets.fromLTRB(12, 10, 12, 8),
            child: Row(
              children: [
                Expanded(
                  child: FilledButton(
                    onPressed:
                        _gpsEnabled ? () => _markAttendance('start_day') : null,
                    style: FilledButton.styleFrom(
                      backgroundColor: _dutyActive
                          ? const Color(0xFF059669)
                          : const Color(0xFF10B981),
                    ),
                    child: Text(_dutyActive ? 'Online (On Duty) ✅' : 'Start Day'),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: FilledButton(
                    onPressed:
                        _gpsEnabled ? () => _markAttendance('end_day') : null,
                    style: FilledButton.styleFrom(
                        backgroundColor: const Color(0xFF0F172A)),
                    child: const Text('End Day (Off)'),
                  ),
                ),
              ],
            ),
          ),

          Expanded(
            child: !_showScanHome && _tabIndex == 0
                ? AddDealerTab(repId: widget.repId)
                : !_showScanHome && _tabIndex == 1
                ? BeatsTab(repId: widget.repId)
                : !_showScanHome && _tabIndex == 2
                    ? OrdersTab(repId: widget.repId)
                    : !_showScanHome && _tabIndex == 3
                        ? MoreTab(
                            repId: widget.repId,
                            repName: widget.repName,
                            repCode: widget.repCode,
                          )
                        : RefreshIndicator(
                            onRefresh: _refreshAll,
                            child: ListView(
                              padding: const EdgeInsets.all(12),
                              children: [
                                if (!_gpsEnabled)
                                  Container(
                                    margin: const EdgeInsets.only(bottom: 10),
                                    padding: const EdgeInsets.all(12),
                                    decoration: BoxDecoration(
                                      color: Colors.red.shade600,
                                      borderRadius: BorderRadius.circular(12),
                                    ),
                                    child: const Text(
                                      'GPS is OFF! Turn ON Location to continue.',
                                      style: TextStyle(
                                          color: Colors.white,
                                          fontWeight: FontWeight.bold),
                                    ),
                                  ),
                                // Approval Status Notices (Green / Red / Amber)
                                ..._notices.take(3).map((n) {
                                  final st = n['status'] as String;
                                  final bg = st == 'approved'
                                      ? const Color(0xFFECFDF5)
                                      : st == 'rejected'
                                          ? const Color(0xFFFEF2F2)
                                          : const Color(0xFFFFFBEB);
                                  final fg = st == 'approved'
                                      ? const Color(0xFF065F46)
                                      : st == 'rejected'
                                          ? const Color(0xFF991B1B)
                                          : const Color(0xFF92400E);
                                  return Container(
                                    margin: const EdgeInsets.only(bottom: 6),
                                    padding: const EdgeInsets.symmetric(
                                        horizontal: 12, vertical: 8),
                                    decoration: BoxDecoration(
                                      color: bg,
                                      borderRadius: BorderRadius.circular(10),
                                    ),
                                    child: Text(
                                      n['label'] as String,
                                      style: TextStyle(
                                          fontSize: 12,
                                          fontWeight: FontWeight.w600,
                                          color: fg),
                                    ),
                                  );
                                }),
                                if (_activeVisit != null)
                                  Container(
                                    margin: const EdgeInsets.only(bottom: 10),
                                    padding: const EdgeInsets.all(12),
                                    decoration: BoxDecoration(
                                      color: Colors.blue.shade50,
                                      borderRadius: BorderRadius.circular(12),
                                      border: Border.all(
                                          color: Colors.blue.shade200),
                                    ),
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Row(
                                          mainAxisAlignment:
                                              MainAxisAlignment.spaceBetween,
                                          children: [
                                            const Text('ACTIVE SHOP VISIT',
                                                style: TextStyle(
                                                    fontSize: 11,
                                                    fontWeight: FontWeight.bold,
                                                    color: Colors.blue)),
                                            Text(
                                              '${(_liveDistanceM ?? 0).round()}m / ${_activeVisit!['radius_m'] ?? 20}m',
                                              style: const TextStyle(
                                                  fontSize: 12,
                                                  fontWeight: FontWeight.bold),
                                            ),
                                          ],
                                        ),
                                        Text('${_activeVisit!['shop_name']}',
                                            style: const TextStyle(
                                                fontSize: 15,
                                                fontWeight: FontWeight.bold)),
                                      ],
                                    ),
                                  ),
                                if (_pendingOffline > 0)
                                  Container(
                                    margin: const EdgeInsets.only(bottom: 10),
                                    padding: const EdgeInsets.all(10),
                                    decoration: BoxDecoration(
                                      color: Colors.amber.shade50,
                                      borderRadius: BorderRadius.circular(12),
                                    ),
                                    child: Row(
                                      children: [
                                        const Icon(Icons.cloud_off,
                                            color: Colors.amber),
                                        const SizedBox(width: 8),
                                        Expanded(
                                          child: Text(
                                              '$_pendingOffline offline scan(s) queued'),
                                        ),
                                        TextButton(
                                          onPressed: _refreshAll,
                                          child: const Text('Sync'),
                                        ),
                                      ],
                                    ),
                                  ),
                                Container(
                                  padding: const EdgeInsets.all(16),
                                  decoration: BoxDecoration(
                                    color: Colors.white,
                                    borderRadius: BorderRadius.circular(14),
                                    border: Border.all(
                                        color: const Color(0xFFE2E8F0)),
                                  ),
                                  child: Column(
                                    children: [
                                      SegmentedButton<String>(
                                        segments: const [
                                          ButtonSegment(
                                            value: 'check_in',
                                            label: Text('Check-In'),
                                            icon: Icon(Icons.login),
                                          ),
                                          ButtonSegment(
                                            value: 'check_out',
                                            label: Text('Check-Out'),
                                            icon: Icon(Icons.logout),
                                          ),
                                        ],
                                        selected: {_checkType},
                                        onSelectionChanged: (val) =>
                                            setState(() => _checkType = val.first),
                                      ),
                                      const SizedBox(height: 14),
                                      SizedBox(
                                        width: double.infinity,
                                        height: 54,
                                        child: FilledButton.icon(
                                          onPressed: _gpsEnabled
                                              ? _openScanner
                                              : null,
                                          icon: const Icon(
                                              Icons.qr_code_scanner,
                                              size: 26),
                                          label: const Text(
                                            'SCAN SHOP QR CODE',
                                            style: TextStyle(
                                                fontSize: 15,
                                                fontWeight: FontWeight.bold),
                                          ),
                                          style: FilledButton.styleFrom(
                                            backgroundColor:
                                                const Color(0xFF059669),
                                            shape: RoundedRectangleBorder(
                                              borderRadius:
                                                  BorderRadius.circular(12),
                                            ),
                                          ),
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                                const SizedBox(height: 14),
                                const Text('Recent Shop Visits',
                                    style: TextStyle(
                                        fontSize: 15,
                                        fontWeight: FontWeight.bold)),
                                const SizedBox(height: 8),
                                if (_loadingScans)
                                  const Center(
                                      child: CircularProgressIndicator())
                                else if (_recentScans.isEmpty)
                                  const Center(
                                      child: Text('No shop scans yet today.',
                                          style: TextStyle(
                                              color: Color(0xFF64748B))))
                                else
                                  ...() {
                                    // Pair IN & OUT into 1 chronological row (IN -> OUT)
                                    final chrono = _recentScans.reversed.toList();
                                    final paired = <Map<String, dynamic>>[];
                                    final openIn = <String, Map<String, dynamic>>{};
                                    for (final s in chrono) {
                                      final key = '${s['dealer_id']}';
                                      if (s['check_type'] == 'check_in') {
                                        final row = {'in': s, 'out': null};
                                        openIn[key] = row;
                                        paired.add(row);
                                      } else if (s['check_type'] == 'check_out') {
                                        if (openIn.containsKey(key)) {
                                          openIn[key]!['out'] = s;
                                          openIn.remove(key);
                                        } else {
                                          paired.add({'in': s, 'out': null});
                                        }
                                      }
                                    }
                                    return paired.reversed.map((pair) {
                                      final inScan = pair['in'] as Map<String, dynamic>;
                                      final outScan = pair['out'] as Map<String, dynamic>?;
                                      final dealer = inScan['dealers'] as Map<String, dynamic>?;
                                      final inDt = DateTime.parse(inScan['scanned_at']).toLocal();
                                      final inStr = DateFormat('h:mm a').format(inDt);
                                      final outStr = outScan != null
                                          ? DateFormat('h:mm a').format(
                                              DateTime.parse(outScan['scanned_at']).toLocal())
                                          : 'In Shop';
                                      return Card(
                                        elevation: 0,
                                        margin: const EdgeInsets.only(bottom: 6),
                                        child: ListTile(
                                          dense: true,
                                          title: Text(
                                            dealer?['shop_name'] ?? 'Shop',
                                            style: const TextStyle(fontWeight: FontWeight.w600),
                                          ),
                                          subtitle: Text('IN $inStr  →  OUT $outStr'),
                                          trailing: Icon(
                                            outScan != null ? Icons.check_circle : Icons.login,
                                            color: outScan != null
                                                ? const Color(0xFF059669)
                                                : const Color(0xFF2563EB),
                                            size: 18,
                                          ),
                                        ),
                                      );
                                    });
                                  }(),
                              ],
                            ),
                          ),
          ),
        ],
      ),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _gpsEnabled ? _openScanner : null,
        backgroundColor: const Color(0xFF059669),
        foregroundColor: Colors.white,
        icon: const Icon(Icons.qr_code_scanner),
        label: const Text('Scan QR'),
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tabIndex,
        onDestinationSelected: (i) => setState(() {
          _tabIndex = i;
          _showScanHome = false;
        }),
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.add_business),
            label: 'Add Dealer',
          ),
          NavigationDestination(
            icon: Icon(Icons.store),
            label: 'Shop List',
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
