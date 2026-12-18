import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import '../services/offline_queue_service.dart';
import 'login_screen.dart';
import 'qr_scanner_screen.dart';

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
  int _pendingOffline = 0;
  List<Map<String, dynamic>> _recentScans = [];
  bool _loadingScans = true;

  @override
  void initState() {
    super.initState();
    _refreshAll();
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
    await Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => QrScannerScreen(
          repId: widget.repId,
          checkType: _checkType,
        ),
      ),
    );
    _refreshAll();
  }

  Future<void> _logout() async {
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
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(widget.repName, style: const TextStyle(fontSize: 16)),
            Text(
              widget.repCode,
              style: const TextStyle(fontSize: 11, color: Colors.white70),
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
      body: RefreshIndicator(
        onRefresh: _refreshAll,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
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

            // Check-in / Check-out Selector & Big Scan Button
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
                      onPressed: _openScanner,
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
                    'GPS location turns on & records automatically on scan',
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
    );
  }
}
