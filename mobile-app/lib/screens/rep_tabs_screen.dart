import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:intl/intl.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:url_launcher/url_launcher.dart';
import '../services/location_service.dart';

class AddDealerTab extends StatefulWidget {
  final String repId;
  const AddDealerTab({super.key, required this.repId});

  @override
  State<AddDealerTab> createState() => _AddDealerTabState();
}

class _AddDealerTabState extends State<AddDealerTab> {
  final _shopNameCtrl = TextEditingController();
  final _shopPhoneCtrl = TextEditingController();
  final _shopAddrCtrl = TextEditingController();
  bool _busy = false;

  void _toast(String msg) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
  }

  Future<void> _addOutlet() async {
    final name = _shopNameCtrl.text.trim();
    if (name.isEmpty) {
      _toast('Enter shop name.');
      return;
    }
    setState(() => _busy = true);
    try {
      final dup = await Supabase.instance.client
          .from('dealers')
          .select('id, shop_name')
          .ilike('shop_name', name)
          .maybeSingle();

      if (dup != null) {
        _toast('Duplicate shop: "${dup['shop_name']}" already exists!');
        setState(() => _busy = false);
        return;
      }

      final loc = await LocationService.getVerifiedPosition();
      if (loc.position == null) {
        _toast(loc.error ?? 'Turn ON GPS to register dealer.');
        setState(() => _busy = false);
        return;
      }

      final nextCode =
          await Supabase.instance.client.rpc('next_dealer_code') as String;

      await Supabase.instance.client.from('dealers').insert({
        'dealer_code': nextCode,
        'shop_name': name,
        'phone': _shopPhoneCtrl.text.trim().isEmpty
            ? null
            : _shopPhoneCtrl.text.trim(),
        'address': _shopAddrCtrl.text.trim().isEmpty
            ? null
            : _shopAddrCtrl.text.trim(),
        'latitude': loc.position!.latitude,
        'longitude': loc.position!.longitude,
        'geofence_radius_m': 20,
        'created_by_rep_id': widget.repId,
        'approval_status': 'pending',
        'is_active': false,
      });
      _shopNameCtrl.clear();
      _shopPhoneCtrl.clear();
      _shopAddrCtrl.clear();
      _toast('Submitted $nextCode! Pending Admin approval. ✅');
    } catch (e) {
      _toast('Outlet error: $e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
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
                const Text('Register New Dealer (Auto DLR-0001)',
                    style:
                        TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
                const SizedBox(height: 12),
                TextField(
                  controller: _shopNameCtrl,
                  decoration: const InputDecoration(
                      labelText: 'Shop Name * (duplicate checked)',
                      border: OutlineInputBorder()),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _shopPhoneCtrl,
                  keyboardType: TextInputType.phone,
                  decoration: const InputDecoration(
                      labelText: 'Phone', border: OutlineInputBorder()),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _shopAddrCtrl,
                  decoration: const InputDecoration(
                      labelText: 'Address', border: OutlineInputBorder()),
                ),
                const SizedBox(height: 14),
                SizedBox(
                  width: double.infinity,
                  height: 48,
                  child: FilledButton.icon(
                    onPressed: _busy ? null : _addOutlet,
                    icon: const Icon(Icons.add_business),
                    style: FilledButton.styleFrom(
                        backgroundColor: const Color(0xFF059669)),
                    label: const Text('Submit Dealer for Approval'),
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

class BeatsTab extends StatefulWidget {
  final String repId;
  const BeatsTab({super.key, required this.repId});

  @override
  State<BeatsTab> createState() => _BeatsTabState();
}

class _BeatsTabState extends State<BeatsTab> {
  List<Map<String, dynamic>> _myShops = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final today = DateFormat('yyyy-MM-dd').format(DateTime.now());
    try {
      final bRes = await Supabase.instance.client
          .from('beat_plans')
          .select('dealer_id, stop_order, notes, dealers(id, shop_name, dealer_code, address)')
          .eq('rep_id', widget.repId)
          .eq('plan_date', today)
          .order('stop_order', ascending: true);

      final dRes = await Supabase.instance.client
          .from('dealers')
          .select('id, shop_name, dealer_code, address, approval_status')
          .eq('created_by_rep_id', widget.repId)
          .order('created_at', ascending: false);

      final seen = <String>{};
      final combined = <Map<String, dynamic>>[];

      for (final b in (bRes as List)) {
        final d = b['dealers'] as Map<String, dynamic>?;
        final id = (d?['id'] ?? b['dealer_id']) as String?;
        if (id != null && seen.add(id)) {
          combined.add({
            'shop_name': d?['shop_name'] ?? 'Shop',
            'dealer_code': d?['dealer_code'] ?? '',
            'address': d?['address'] ?? b['notes'] ?? '',
            'stop_order': b['stop_order'],
            'status': 'Beat #${b['stop_order']}',
          });
        }
      }

      for (final d in (dRes as List)) {
        final id = d['id'] as String?;
        if (id != null && seen.add(id)) {
          combined.add({
            'shop_name': d['shop_name'] ?? 'Shop',
            'dealer_code': d['dealer_code'] ?? '',
            'address': d['address'] ?? '',
            'stop_order': null,
            'status': (d['approval_status'] ?? 'approved').toString().toUpperCase(),
          });
        }
      }

      if (mounted) {
        setState(() {
          _myShops = combined;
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
    if (_myShops.isEmpty) {
      return const Center(
        child: Padding(
          padding: EdgeInsets.all(24),
          child: Text(
            'No shops assigned or registered to you yet.',
            style: TextStyle(color: Color(0xFF64748B)),
          ),
        ),
      );
    }

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView.builder(
        padding: const EdgeInsets.all(16),
        itemCount: _myShops.length,
        itemBuilder: (ctx, i) {
          final s = _myShops[i];
          return Card(
            elevation: 0,
            margin: const EdgeInsets.only(bottom: 10),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(12),
              side: const BorderSide(color: Color(0xFFE2E8F0)),
            ),
            child: ListTile(
              leading: CircleAvatar(
                backgroundColor: const Color(0xFF059669),
                foregroundColor: Colors.white,
                child: Text('${i + 1}'),
              ),
              title: Text(
                '${s['shop_name']}',
                style: const TextStyle(fontWeight: FontWeight.bold),
              ),
              subtitle: Text('${s['dealer_code']} • ${s['address']}'),
              trailing: Text(
                '${s['status']}',
                style: const TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.bold,
                  color: Color(0xFF2563EB),
                ),
              ),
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
  List<Map<String, dynamic>> _allDealers = [];
  List<Map<String, dynamic>> _myDealers = [];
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
    final today = DateFormat('yyyy-MM-dd').format(DateTime.now());
    try {
      final dRes = await Supabase.instance.client
          .from('dealers')
          .select()
          .eq('is_active', true)
          .order('shop_name');
      final bRes = await Supabase.instance.client
          .from('beat_plans')
          .select('dealer_id')
          .eq('rep_id', widget.repId)
          .eq('plan_date', today);
      final pRes = await Supabase.instance.client
          .from('products')
          .select()
          .eq('is_active', true)
          .order('name');

      final dealersList = List<Map<String, dynamic>>.from(dRes);
      final beatIds = (bRes as List).map((e) => e['dealer_id']).toSet();
      final own = dealersList
          .where((d) =>
              beatIds.contains(d['id']) ||
              d['created_by_rep_id'] == widget.repId)
          .toList();

      if (mounted) {
        setState(() {
          _allDealers = dealersList;
          _myDealers = own;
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
      final orderNo =
          'ORD-${DateTime.now().millisecondsSinceEpoch.toString().substring(7)}';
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
      _toast('Select your shop & enter amount.');
      return;
    }
    setState(() => _busy = true);
    try {
      await Supabase.instance.client.from('collections').insert({
        'rep_id': widget.repId,
        'dealer_id': _colDealerId,
        'amount': double.tryParse(_colAmtCtrl.text.trim()) ?? 0,
        'method': _colMethod,
        'reference_no':
            _colRefCtrl.text.trim().isEmpty ? null : _colRefCtrl.text.trim(),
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
                    style:
                        TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  value: _orderDealerId,
                  hint: const Text('Select Shop'),
                  items: _allDealers
                      .map((d) => DropdownMenuItem(
                            value: d['id'] as String,
                            child: Text(d['shop_name'] ?? ''),
                          ))
                      .toList(),
                  onChanged: (v) => setState(() => _orderDealerId = v),
                  decoration:
                      const InputDecoration(border: OutlineInputBorder()),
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
                const Text('Record Payment (My Shops Only)',
                    style:
                        TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  value: _colDealerId,
                  hint: Text(_myDealers.isEmpty
                      ? 'No shops assigned/registered to you'
                      : 'Select Your Shop'),
                  items: _myDealers
                      .map((d) => DropdownMenuItem(
                            value: d['id'] as String,
                            child: Text(
                                '${d['shop_name']} (${d['dealer_code']})'),
                          ))
                      .toList(),
                  onChanged: (v) => setState(() => _colDealerId = v),
                  decoration:
                      const InputDecoration(border: OutlineInputBorder()),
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
                              value: 'bank_transfer',
                              child: Text('Bank Transfer')),
                          DropdownMenuItem(
                              value: 'credit', child: Text('Credit')),
                          DropdownMenuItem(
                              value: 'pending',
                              child: Text('Pending Payment')),
                        ],
                        onChanged: (v) =>
                            setState(() => _colMethod = v ?? 'cash'),
                        decoration: const InputDecoration(
                            border: OutlineInputBorder()),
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
  final String repName;
  final String repCode;
  const MoreTab({
    super.key,
    required this.repId,
    required this.repName,
    required this.repCode,
  });

  @override
  State<MoreTab> createState() => _MoreTabState();
}

class _MoreTabState extends State<MoreTab> {
  final _shopNameCtrl = TextEditingController();
  final _shopPhoneCtrl = TextEditingController();
  final _shopAddrCtrl = TextEditingController();
  final _expAmtCtrl = TextEditingController();
  final _expOtherCtrl = TextEditingController();
  final _expDescCtrl = TextEditingController();
  String _expCat = 'petrol';
  String? _expBillPhotoUrl;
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

  // Register New Dealer with Duplicate Name Check + Auto DLR-0001 + Pending Approval
  Future<void> _addOutlet() async {
    final name = _shopNameCtrl.text.trim();
    if (name.isEmpty) {
      _toast('Enter shop name.');
      return;
    }
    setState(() => _busy = true);
    try {
      final dup = await Supabase.instance.client
          .from('dealers')
          .select('id, shop_name')
          .ilike('shop_name', name)
          .maybeSingle();

      if (dup != null) {
        _toast('Duplicate shop: "${dup['shop_name']}" already exists!');
        setState(() => _busy = false);
        return;
      }

      final loc = await LocationService.getVerifiedPosition();
      if (loc.position == null) {
        _toast(loc.error ?? 'Turn ON GPS to register dealer.');
        setState(() => _busy = false);
        return;
      }

      final nextCode =
          await Supabase.instance.client.rpc('next_dealer_code') as String;

      await Supabase.instance.client.from('dealers').insert({
        'dealer_code': nextCode,
        'shop_name': name,
        'phone': _shopPhoneCtrl.text.trim().isEmpty
            ? null
            : _shopPhoneCtrl.text.trim(),
        'address': _shopAddrCtrl.text.trim().isEmpty
            ? null
            : _shopAddrCtrl.text.trim(),
        'latitude': loc.position!.latitude,
        'longitude': loc.position!.longitude,
        'geofence_radius_m': 20,
        'created_by_rep_id': widget.repId,
        'approval_status': 'pending',
        'is_active': false,
      });
      _shopNameCtrl.clear();
      _shopPhoneCtrl.clear();
      _shopAddrCtrl.clear();
      _toast('Submitted $nextCode! Pending Admin approval. ✅');
    } catch (e) {
      _toast('Outlet error: $e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _pickBillPhoto() async {
    final picker = ImagePicker();
    final photo = await picker.pickImage(
      source: ImageSource.camera,
      maxWidth: 500,
      maxHeight: 500,
      imageQuality: 60,
    );
    if (photo == null) return;
    final bytes = await photo.readAsBytes();
    setState(() {
      _expBillPhotoUrl = 'data:image/jpeg;base64,${base64Encode(bytes)}';
    });
  }

  Future<void> _submitExpense() async {
    if (_expAmtCtrl.text.trim().isEmpty) {
      _toast('Enter amount.');
      return;
    }
    if (_expCat == 'other' && _expOtherCtrl.text.trim().isEmpty) {
      _toast('Enter reason for Other expense.');
      return;
    }
    if (_expBillPhotoUrl == null) {
      _toast('Bill photo is required!');
      return;
    }
    setState(() => _busy = true);
    try {
      final desc = _expCat == 'other'
          ? 'Other: ${_expOtherCtrl.text.trim()}${_expDescCtrl.text.trim().isNotEmpty ? ' | ${_expDescCtrl.text.trim()}' : ''}'
          : (_expDescCtrl.text.trim().isEmpty ? null : _expDescCtrl.text.trim());

      await Supabase.instance.client.from('expenses').insert({
        'rep_id': widget.repId,
        'category': _expCat,
        'amount': double.tryParse(_expAmtCtrl.text.trim()) ?? 0,
        'description': desc,
        'receipt_photo_url': _expBillPhotoUrl,
      });
      _expAmtCtrl.clear();
      _expOtherCtrl.clear();
      _expDescCtrl.clear();
      setState(() => _expBillPhotoUrl = null);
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
      final reason = _leaveReasonCtrl.text.trim();
      await Supabase.instance.client.from('leaves').insert({
        'rep_id': widget.repId,
        'leave_date': today,
        'reason': reason.isEmpty ? null : reason,
      });
      _leaveReasonCtrl.clear();
      _toast('Leave request submitted! ✅');

      final msg = Uri.encodeComponent(
        'RouteForce Leave Request\nRep: ${widget.repName} (ETF: ${widget.repCode})\nDate: $today\nReason: ${reason.isEmpty ? "-" : reason}',
      );
      final waUri = Uri.parse('https://wa.me/?text=$msg');
      if (await canLaunchUrl(waUri)) {
        await launchUrl(waUri, mode: LaunchMode.externalApplication);
      }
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

        // Register New Dealer (Auto DLR-0001)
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
                const Text('Register New Dealer (Auto DLR-0001)',
                    style: TextStyle(fontWeight: FontWeight.bold)),
                const SizedBox(height: 8),
                TextField(
                  controller: _shopNameCtrl,
                  decoration: const InputDecoration(
                      labelText: 'Shop Name * (duplicate checked)',
                      border: OutlineInputBorder()),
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
                    child: const Text('Submit Dealer for Approval'),
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),

        // Expense Claim (Other reason + Mandatory Bill Photo)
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
                            labelText: 'Amount (Rs.) *',
                            border: OutlineInputBorder()),
                      ),
                    ),
                  ],
                ),
                if (_expCat == 'other') ...[
                  const SizedBox(height: 8),
                  TextField(
                    controller: _expOtherCtrl,
                    decoration: const InputDecoration(
                        labelText: 'Reason for Other *',
                        border: OutlineInputBorder()),
                  ),
                ],
                const SizedBox(height: 8),
                TextField(
                  controller: _expDescCtrl,
                  decoration: const InputDecoration(
                      labelText: 'Optional Notes',
                      border: OutlineInputBorder()),
                ),
                const SizedBox(height: 8),
                SizedBox(
                  width: double.infinity,
                  child: OutlinedButton.icon(
                    onPressed: _pickBillPhoto,
                    icon: const Icon(Icons.camera_alt),
                    label: Text(_expBillPhotoUrl != null
                        ? 'Bill Photo Attached ✅'
                        : 'Capture Bill Photo *'),
                  ),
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

        // Leave Request (+ WhatsApp)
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
                const Text('Request Leave (Sends WhatsApp)',
                    style: TextStyle(fontWeight: FontWeight.bold)),
                const SizedBox(height: 8),
                TextField(
                  controller: _leaveReasonCtrl,
                  decoration: const InputDecoration(
                      labelText: 'Reason *', border: OutlineInputBorder()),
                ),
                const SizedBox(height: 8),
                SizedBox(
                  width: double.infinity,
                  child: FilledButton(
                    onPressed: _busy ? null : _requestLeave,
                    style: FilledButton.styleFrom(
                        backgroundColor: const Color(0xFF0F172A)),
                    child: const Text('Submit Leave & WhatsApp'),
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
