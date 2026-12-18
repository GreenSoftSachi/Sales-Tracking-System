import 'dart:convert';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

class OfflineQueueService {
  static const _queueKey = 'offline_qr_scans_queue';

  static Future<void> enqueueScan(Map<String, dynamic> payload) async {
    final prefs = await SharedPreferences.getInstance();
    final existing = prefs.getStringList(_queueKey) ?? [];
    existing.add(jsonEncode(payload));
    await prefs.setStringList(_queueKey, existing);
  }

  static Future<int> pendingCount() async {
    final prefs = await SharedPreferences.getInstance();
    return (prefs.getStringList(_queueKey) ?? []).length;
  }

  static Future<int> syncPendingScans() async {
    final prefs = await SharedPreferences.getInstance();
    final existing = prefs.getStringList(_queueKey) ?? [];
    if (existing.isEmpty) return 0;

    final supabase = Supabase.instance.client;
    final remaining = <String>[];
    int synced = 0;

    for (final raw in existing) {
      try {
        final data = jsonDecode(raw) as Map<String, dynamic>;
        await supabase.rpc('record_qr_scan', params: data);
        synced++;
      } catch (_) {
        remaining.add(raw);
      }
    }

    await prefs.setStringList(_queueKey, remaining);
    return synced;
  }
}
