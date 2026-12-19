import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:intl/intl.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import '../services/location_service.dart';

class BeatsTab extends StatefulWidget {
  final String repId;
  const BeatsTab({super.key, required this.repId});

  @override
  State<BeatsTab> createState() => _BeatsTabState();
}

class _BeatsTabState extends State<BeatsTab> {
  List<Map<String, dynamic>> _beats = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final today = DateFormat('yyyy-MM-dd').format(DateTime.now());
    try {
      final data = await Supabase.instance.client
          .from('beat_plans')
          .select('*, dealers(shop_name, dealer_code, address)')
          .eq('rep_id', widget.repId)
          .eq('plan_date', today)
          .order('stop_order', ascending: true);
      if (mounted) {
        setState(() {
          _beats = List<Map<String, dynamic>>.from(data);
          _loading = false;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_beats.isEmpty) {
      return const Center(
        child: Padding(
          padding: EdgeInsets.all(24),
          child: Text(
            'No outlets assigned for today yet.',
            style: TextStyle(color: Color(0xFF64748B)),
          ),
        ),
      );
    }

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView.builder(
        padding: const EdgeInsets.all(16),
        itemCount: _beats.length,
        itemBuilder: (ctx, i) {
          final b = _beats[i];
          final d = b['dealers'] as Map<String, dynamic>?;
          return Card(
            elevation: 0,
            margin: const EdgeInsets.only(bottom: 10),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(12),
              side: const BorderSide(color: Color(0xFFE2E8F0)),
            ),
            child: ListTile(
              leading: CircleAvatar(
                backgroundColor: const Color(0xFF2563EB),
                foregroundColor: Colors.white,
                child: Text('${b['stop_order'] ?? i + 1}'),
              ),
              title: Text(
                d?['shop_name'] ?? 'Outlet',
                style: const TextStyle(fontWeight: FontWeight.bold),
              ),
              subtitle: Text(d?['address'] ?? b['notes'] ?? ''),
            ),
          );
        },
      ),
    );
  }
}

class OrdersTab extends StatefulWidget {
  final String repId;
  const OrdersTab({super.key, required this.repId});

  @override
  State<OrdersTab> createState() => _OrdersTabState();
}

class _OrdersTabState extends State<OrdersTab> {
  List<Map<String, dynamic>> _dealers = [];
  List<Map<String, dynamic>> _products = [];
  final Map<String, int> _cart = {};
  String? _orderDealerId;
  String? _colDealerId;
  String _colMethod = 'cash';
  final _colAmtCtrl = TextEditingController();
  final _colRefCtrl = TextEditingController();
  bool _loading = true;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final dRes = await Supabase.instance.client
          .from('dealers')
          .select()
          .eq('is_active', true)
          .order('shop_name');
      final pRes = await Supabase.instance.client
          .from('products')
          .select()
          .eq('is_active', true)
          .order('name');
      if (mounted) {
        setState(() {
          _dealers = List<Map<String, dynamic>>.from(dRes);
          _products = List<Map<String, dynamic>>.from(pRes);
          _loading = false;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _toast(String msg) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
  }

  Future<void> _submitOrder() async {
    if (_orderDealerId == null) {
      _toast('Please select a shop first.');
      return;
    }
    final items = _products
        .where((p) => (_cart[p['id']] ?? 0) > 0)
        .map((p) {
          final qty = _cart[p['id']]!;
          final price = (p['unit_price'] as num).toDouble();
          return {
            'product_id': p['id'],
            'product_name': p['name'],
            'qty': qty,
            'unit_price': price,
            'line_total': qty * price,
          };
        })
        .toList();

    if (items.isEmpty) {
      _toast('Enter quantity for at least 1 product.');
      return;
    }

    setState(() => _busy = true);
    try {
      final total = items.fold<double>(
        0,
        (s, i) => s + (i['line_total'] as double),
      );
      final orderNo = 'ORD-${DateTime.now().millisecondsSinceEpoch.toString().substring(7)}';
      final order = await Supabase.instance.client
          .from('orders')
          .insert({
            'order_no': orderNo,
            'rep_id': widget.repId,
            'dealer_id': _orderDealerId,
            'total_amount': total,
            'status': 'pending',
          })
          .select()
          .single();

      await Supabase.instance.client.from('order_items').insert(
            items.map((i) => {...i, 'order_id': order['id']}).toList(),
          );

      setState(() => _cart.clear());
      _toast('Order $orderNo placed! Total Rs. ${total.toStringAsFixed(0)}');
    } catch (e) {
      _toast('Order failed: $e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _submitCollection() async {
    if (_colDealerId == null || _colAmtCtrl.text.trim().isEmpty) {
      _toast('Select shop & enter amount.');
      return;
    }
    setState(() => _busy = true);
    try {
      await Supabase.instance.client.from('collections').insert({
        'rep_id': widget.repId,
        'dealer_id': _colDealerId,
        'amount': double.tryParse(_colAmtCtrl.text.trim()) ?? 0,
        'method': _colMethod,
        'reference_no': _colRefCtrl.text.trim().isEmpty
            ? null
            : _colRefCtrl.text.trim(),
      });
      _colAmtCtrl.clear();
      _colRefCtrl.clear();
      _toast('Payment recorded!');
    } catch (e) {
      _toast('Payment failed: $e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const Center(child: CircularProgressIndicator());

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          elevation: 0,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(14),
            side: const BorderSide(color: Color(0xFFE2E8F0)),
          ),
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Place Sales Order',
                    style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  value: _orderDealerId,
                  hint: const Text('Select Shop'),
                  items: _dealers
                      .map((d) => DropdownMenuItem(
                            value: d['id'] as String,
                            child: Text(d['shop_name'] ?? ''),
                          ))
                      .toList(),
                  onChanged: (v) => setState(() => _orderDealerId = v),
                  decoration: const InputDecoration(border: OutlineInputBorder()),
                ),
                const SizedBox(height: 10),
                ..._products.map((p) {
                  final id = p['id'] as String;
                  final qty = _cart[id] ?? 0;
                  return ListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    title: Text(p['name'] ?? '',
                        style: const TextStyle(fontWeight: FontWeight.w600)),
                    subtitle: Text(
                        'Rs. ${p['unit_price']} • Stock: ${p['stock_qty']}'),
                    trailing: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        IconButton(
                          icon: const Icon(Icons.remove_circle_outline),
                          onPressed: qty > 0
                              ? () => setState(() => _cart[id] = qty - 1)
                              : null,
                        ),
                        Text('$qty',
                            style:
                                const TextStyle(fontWeight: FontWeight.bold)),
                        IconButton(
                          icon: const Icon(Icons.add_circle_outline),
                          onPressed: () =>
                              setState(() => _cart[id] = qty + 1),
                        ),
                      ],
                    ),
                  );
                }),
                const SizedBox(height: 8),
                SizedBox(
                  width: double.infinity,
                  child: FilledButton(
                    onPressed: _busy ? null : _submitOrder,
                    style: FilledButton.styleFrom(
                        backgroundColor: const Color(0xFF059669)),
                    child: const Text('Submit Order'),
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 16),
        Card(
          elevation: 0,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(14),
            side: const BorderSide(color: Color(0xFFE2E8F0)),
          ),
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Record Payment / Collection',
                    style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  value: _colDealerId,
                  hint: const Text('Select Shop'),
                  items: _dealers
                      .map((d) => DropdownMenuItem(
                            value: d['id'] as String,
                            child: Text(d['shop_name'] ?? ''),
                          ))
                      .toList(),
                  onChanged: (v) => setState(() => _colDealerId = v),
                  decoration: const InputDecoration(border: OutlineInputBorder()),
                ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: _colAmtCtrl,
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(
                          labelText: 'Amount (Rs.)',
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: DropdownButtonFormField<String>(
                        value: _colMethod,
                        items: const [
                          DropdownMenuItem(value: 'cash', child: Text('Cash')),
                          DropdownMenuItem(
                              value: 'cheque', child: Text('Cheque')),
                          DropdownMenuItem(
                              value: 'credit', child: Text('Credit')),
                        ],
                        onChanged: (v) =>
                            setState(() => _colMethod = v ?? 'cash'),
                        decoration:
                            const InputDecoration(border: OutlineInputBorder()),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _colRefCtrl,
                  decoration: const InputDecoration(
                    labelText: 'Cheque / Ref No (optional)',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 10),
                SizedBox(
                  width: double.infinity,
                  child: FilledButton(
                    onPressed: _busy ? null : _submitCollection,
                    style: FilledButton.styleFrom(
                        backgroundColor: const Color(0xFF0F172A)),
                    child: const Text('Save Payment'),
                  ),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class MoreTab extends StatefulWidget {
  final String repId;
  const MoreTab({super.key, required this.repId});

  @override
  State<MoreTab> createState() => _MoreTabState();
}

class _MoreTabState extends State<MoreTab> {
  final _shopCodeCtrl = TextEditingController();
  final _shopNameCtrl = TextEditingController();
  final _shopPhoneCtrl = TextEditingController();
  final _shopAddrCtrl = TextEditingController();
  final _expAmtCtrl = TextEditingController();
  final _expDescCtrl = TextEditingController();
  String _expCat = 'petrol';
  final _leaveReasonCtrl = TextEditingController();
  bool _busy = false;
  int _scansToday = 0;
  double _ordersTotal = 0;

  @override
  void initState() {
    super.initState();
    _loadSummary();
  }

  Future<void> _loadSummary() async {
    final today = DateFormat('yyyy-MM-dd').format(DateTime.now());
    try {
      final sRes = await Supabase.instance.client
          .from('scans')
          .select('id')
          .eq('rep_id', widget.repId)
          .gte('scanned_at', '${today}T00:00:00.000Z');
      final oRes = await Supabase.instance.client
          .from('orders')
          .select('total_amount')
          .eq('rep_id', widget.repId);

      if (mounted) {
        setState(() {
          _scansToday = (sRes as List).length;
          _ordersTotal = (oRes as List).fold<double>(
            0,
            (sum, r) => sum + ((r['total_amount'] as num?)?.toDouble() ?? 0),
          );
        });
      }
    } catch (_) {}
  }

  void _toast(String msg) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
  }

  Future<void> _markAttendance(String action) async {
    setState(() => _busy = true);
    final loc = await LocationService.getVerifiedPosition();
    if (loc.position == null) {
      _toast(loc.error ?? 'GPS required for attendance.');
      setState(() => _busy = false);
      return;
    }
    try {
      await Supabase.instance.client.from('attendance').insert({
        'rep_id': widget.repId,
        'action': action,
        'latitude': loc.position!.latitude,
        'longitude': loc.position!.longitude,
      });
      _toast(action == 'start_day' ? 'Day Started! ✅' : 'Day Ended! ✅');
    } catch (e) {
      _toast('Attendance error: $e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _addOutlet() async {
    if (_shopCodeCtrl.text.trim().isEmpty ||
        _shopNameCtrl.text.trim().isEmpty) {
      _toast('Enter dealer code & shop name.');
      return;
    }
    setState(() => _busy = true);
    final loc = await LocationService.getVerifiedPosition();
    if (loc.position == null) {
      _toast(loc.error ?? 'Turn ON GPS to add outlet.');
      setState(() => _busy = false);
      return;
    }
    try {
      await Supabase.instance.client.from('dealers').insert({
        'dealer_code': _shopCodeCtrl.text.trim().toUpperCase(),
        'shop_name': _shopNameCtrl.text.trim(),
        'phone': _shopPhoneCtrl.text.trim().isEmpty
            ? null
            : _shopPhoneCtrl.text.trim(),
        'address': _shopAddrCtrl.text.trim().isEmpty
            ? null
            : _shopAddrCtrl.text.trim(),
        'latitude': loc.position!.latitude,
        'longitude': loc.position!.longitude,
        'geofence_radius_m': 25,
      });
      _shopCodeCtrl.clear();
      _shopNameCtrl.clear();
      _shopPhoneCtrl.clear();
      _shopAddrCtrl.clear();
      _toast('New outlet registered with GPS! ✅');
    } catch (e) {
      _toast('Outlet error: $e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _submitExpense() async {
    if (_expAmtCtrl.text.trim().isEmpty) return;
    setState(() => _busy = true);
    try {
      await Supabase.instance.client.from('expenses').insert({
        'rep_id': widget.repId,
        'category': _expCat,
        'amount': double.tryParse(_expAmtCtrl.text.trim()) ?? 0,
        'description': _expDescCtrl.text.trim().isEmpty
            ? null
            : _expDescCtrl.text.trim(),
      });
      _expAmtCtrl.clear();
      _expDescCtrl.clear();
      _toast('Expense claim submitted! ✅');
    } catch (e) {
      _toast('Expense error: $e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _requestLeave() async {
    setState(() => _busy = true);
    try {
      final today = DateFormat('yyyy-MM-dd').format(DateTime.now());
      await Supabase.instance.client.from('leaves').insert({
        'rep_id': widget.repId,
        'leave_date': today,
        'reason': _leaveReasonCtrl.text.trim().isEmpty
            ? null
            : _leaveReasonCtrl.text.trim(),
      });
      _leaveReasonCtrl.clear();
      _toast('Leave request submitted! ✅');
    } catch (e) {
      _toast('Leave error: $e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        // Personal Summary
        Row(
          children: [
            Expanded(
              child: Card(
                elevation: 0,
                color: const Color(0xFFECFDF5),
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(
                    children: [
                      const Text('Scans Today',
                          style: TextStyle(fontSize: 12)),
                      Text('$_scansToday',
                          style: const TextStyle(
                              fontSize: 22, fontWeight: FontWeight.bold)),
                    ],
                  ),
                ),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: Card(
                elevation: 0,
                color: const Color(0xFFEFF6FF),
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(
                    children: [
                      const Text('Total Orders',
                          style: TextStyle(fontSize: 12)),
                      Text('Rs. ${_ordersTotal.toStringAsFixed(0)}',
                          style: const TextStyle(
                              fontSize: 18, fontWeight: FontWeight.bold)),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 12),

        // Daily Attendance
        Card(
          elevation: 0,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(14),
            side: const BorderSide(color: Color(0xFFE2E8F0)),
          ),
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Daily Attendance (GPS)',
                    style: TextStyle(fontWeight: FontWeight.bold)),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(
                      child: FilledButton(
                        onPressed:
                            _busy ? null : () => _markAttendance('start_day'),
                        style: FilledButton.styleFrom(
                            backgroundColor: const Color(0xFF059669)),
                        child: const Text('Start Day'),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: FilledButton(
                        onPressed:
                            _busy ? null : () => _markAttendance('end_day'),
                        style: FilledButton.styleFrom(
                            backgroundColor: const Color(0xFF0F172A)),
                        child: const Text('End Day'),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),

        // Register New Outlet
        Card(
          elevation: 0,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(14),
            side: const BorderSide(color: Color(0xFFE2E8F0)),
          ),
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Register New Outlet (Current GPS)',
                    style: TextStyle(fontWeight: FontWeight.bold)),
                const SizedBox(height: 8),
                TextField(
                  controller: _shopCodeCtrl,
                  decoration: const InputDecoration(
                      labelText: 'Dealer Code (e.g. DLR-099)',
                      border: OutlineInputBorder()),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: _shopNameCtrl,
                  decoration: const InputDecoration(
                      labelText: 'Shop Name', border: OutlineInputBorder()),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: _shopPhoneCtrl,
                  decoration: const InputDecoration(
                      labelText: 'Phone', border: OutlineInputBorder()),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: _shopAddrCtrl,
                  decoration: const InputDecoration(
                      labelText: 'Address', border: OutlineInputBorder()),
                ),
                const SizedBox(height: 8),
                SizedBox(
                  width: double.infinity,
                  child: FilledButton(
                    onPressed: _busy ? null : _addOutlet,
                    child: const Text('Save Outlet at GPS'),
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),

        // Expense Claim
        Card(
          elevation: 0,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(14),
            side: const BorderSide(color: Color(0xFFE2E8F0)),
          ),
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Expense Claim',
                    style: TextStyle(fontWeight: FontWeight.bold)),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: DropdownButtonFormField<String>(
                        value: _expCat,
                        items: const [
                          DropdownMenuItem(
                              value: 'petrol', child: Text('Petrol')),
                          DropdownMenuItem(value: 'food', child: Text('Food')),
                          DropdownMenuItem(
                              value: 'other', child: Text('Other')),
                        ],
                        onChanged: (v) =>
                            setState(() => _expCat = v ?? 'petrol'),
                        decoration:
                            const InputDecoration(border: OutlineInputBorder()),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: TextField(
                        controller: _expAmtCtrl,
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(
                            labelText: 'Amount (Rs.)',
                            border: OutlineInputBorder()),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: _expDescCtrl,
                  decoration: const InputDecoration(
                      labelText: 'Bill Description',
                      border: OutlineInputBorder()),
                ),
                const SizedBox(height: 8),
                SizedBox(
                  width: double.infinity,
                  child: FilledButton(
                    onPressed: _busy ? null : _submitExpense,
                    style: FilledButton.styleFrom(
                        backgroundColor: Colors.amber.shade700),
                    child: const Text('Submit Expense'),
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),

        // Leave Request
        Card(
          elevation: 0,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(14),
            side: const BorderSide(color: Color(0xFFE2E8F0)),
          ),
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Request Leave (Today)',
                    style: TextStyle(fontWeight: FontWeight.bold)),
                const SizedBox(height: 8),
                TextField(
                  controller: _leaveReasonCtrl,
                  decoration: const InputDecoration(
                      labelText: 'Reason', border: OutlineInputBorder()),
                ),
                const SizedBox(height: 8),
                SizedBox(
                  width: double.infinity,
                  child: FilledButton(
                    onPressed: _busy ? null : _requestLeave,
                    style: FilledButton.styleFrom(
                        backgroundColor: const Color(0xFF0F172A)),
                    child: const Text('Submit Leave Request'),
                  ),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}
