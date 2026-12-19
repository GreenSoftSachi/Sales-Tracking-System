import 'package:flutter/material.dart';
import 'package:local_auth/local_auth.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'home_screen.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  bool _isSignUp = false;
  final _nameController = TextEditingController();
  final _phoneController = TextEditingController();
  final _codeController = TextEditingController();
  final _pinController = TextEditingController();
  final LocalAuthentication _localAuth = LocalAuthentication();

  bool _rememberMe = true;
  bool _canUseBiometrics = false;
  bool _loading = false;
  String? _error;
  String? _success;

  @override
  void initState() {
    super.initState();
    _loadSavedCredentials();
  }

  Future<void> _loadSavedCredentials() async {
    final prefs = await SharedPreferences.getInstance();
    final remember = prefs.getBool('remember_me') ?? true;
    final savedCode = prefs.getString('saved_etf_code') ?? '';
    final savedPin = prefs.getString('saved_etf_pin') ?? '';

    bool bioAvailable = false;
    try {
      bioAvailable = await _localAuth.canCheckBiometrics &&
          await _localAuth.isDeviceSupported();
    } catch (_) {}

    if (mounted) {
      setState(() {
        _rememberMe = remember;
        _canUseBiometrics = bioAvailable && savedCode.isNotEmpty;
        if (savedCode.isNotEmpty) {
          _codeController.text = savedCode;
        }
        if (remember && savedPin.isNotEmpty) {
          _pinController.text = savedPin;
        }
      });
    }
  }

  Future<void> _biometricLogin() async {
    try {
      final didAuth = await _localAuth.authenticate(
        localizedReason: 'Unlock RouteForce with Fingerprint',
        options: const AuthenticationOptions(biometricOnly: true),
      );
      if (didAuth) {
        await _submit();
      }
    } catch (e) {
      setState(() => _error = 'Fingerprint failed: $e');
    }
  }

  Future<void> _requestForgotPin() async {
    final code = _codeController.text.trim().toUpperCase();
    if (code.isEmpty) {
      setState(() => _error = 'Enter your ETF Number first, then tap Forgot PIN.');
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
      _success = null;
    });
    try {
      await Supabase.instance.client.from('reps').update({
        'pin_reset_requested': true,
        'pin_reset_requested_at': DateTime.now().toUtc().toIso8601String(),
      }).eq('employee_code', code);

      setState(() {
        _loading = false;
        _success =
            'PIN reset request sent for ETF $code. Ask Admin to reset or view your PIN.';
      });
    } catch (e) {
      setState(() {
        _loading = false;
        _error = 'Could not send request: $e';
      });
    }
  }

  Future<void> _submit() async {
    final code = _codeController.text.trim().toUpperCase();
    final pin = _pinController.text.trim();

    if (code.isEmpty) {
      setState(() => _error = 'Please enter your ETF Number (e.g. 268)');
      return;
    }

    setState(() {
      _loading = true;
      _error = null;
      _success = null;
    });

    try {
      if (_isSignUp) {
        final name = _nameController.text.trim();
        if (name.isEmpty || pin.isEmpty) {
          setState(() {
            _error = 'Please enter Full Name, ETF Number, and 4-digit PIN.';
            _loading = false;
          });
          return;
        }

        await Supabase.instance.client.from('reps').insert({
          'employee_code': code,
          'full_name': name,
          'phone': _phoneController.text.trim().isEmpty
              ? null
              : _phoneController.text.trim(),
          'pin': pin,
          'is_active': false,
        });

        setState(() {
          _isSignUp = false;
          _loading = false;
          _success =
              'Registered! ETF $code is pending Admin approval in the Dashboard.';
        });
        return;
      }

      final res = await Supabase.instance.client
          .from('reps')
          .select()
          .eq('employee_code', code)
          .maybeSingle();

      if (res == null) {
        setState(() {
          _error = 'ETF Number not found. Please Sign Up first.';
          _loading = false;
        });
        return;
      }

      if (res['is_active'] != true) {
        setState(() {
          _error = 'Account pending Admin approval. Contact your manager.';
          _loading = false;
        });
        return;
      }

      final savedPin = res['pin'] as String?;
      if (savedPin != null && savedPin.isNotEmpty && savedPin != pin) {
        setState(() {
          _error = 'Incorrect PIN.';
          _loading = false;
        });
        return;
      }

      final prefs = await SharedPreferences.getInstance();
      await prefs.setBool('remember_me', _rememberMe);
      await prefs.setString('saved_etf_code', code);
      if (_rememberMe) {
        await prefs.setString('saved_etf_pin', pin);
        await prefs.setString('rep_id', res['id'] as String);
        await prefs.setString('rep_name', res['full_name'] as String);
        await prefs.setString('rep_code', res['employee_code'] as String);
      } else {
        await prefs.remove('saved_etf_pin');
      }

      if (!mounted) return;
      Navigator.of(context).pushReplacement(
        MaterialPageRoute(
          builder: (_) => HomeScreen(
            repId: res['id'] as String,
            repName: res['full_name'] as String,
            repCode: res['employee_code'] as String,
          ),
        ),
      );
    } catch (e) {
      setState(() {
        _error = e.toString().contains('duplicate')
            ? 'This ETF Number is already registered.'
            : 'Connection error: $e';
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: Card(
              elevation: 0,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(16),
                side: const BorderSide(color: Color(0xFFE2E8F0)),
              ),
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    // Logo #4: Force Bolt
                    Container(
                      width: 60,
                      height: 60,
                      decoration: BoxDecoration(
                        color: const Color(0xFF18181B),
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(
                            color: const Color(0xFFF59E0B), width: 2.5),
                      ),
                      child: const Icon(
                        Icons.bolt,
                        size: 36,
                        color: Color(0xFFF59E0B),
                      ),
                    ),
                    const SizedBox(height: 12),
                    const Text(
                      'RouteForce',
                      style: TextStyle(
                        fontSize: 22,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                    const Text(
                      'Techsas International (Pvt) Ltd',
                      style: TextStyle(
                        fontSize: 12,
                        color: Color(0xFFD97706),
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: 16),
                    SegmentedButton<bool>(
                      segments: const [
                        ButtonSegment(value: false, label: Text('Sign In')),
                        ButtonSegment(
                            value: true, label: Text('New Rep Sign Up')),
                      ],
                      selected: {_isSignUp},
                      onSelectionChanged: (v) {
                        setState(() {
                          _isSignUp = v.first;
                          _error = null;
                          _success = null;
                        });
                      },
                    ),
                    const SizedBox(height: 18),
                    if (_isSignUp) ...[
                      TextField(
                        controller: _nameController,
                        decoration: InputDecoration(
                          labelText: 'Full Name *',
                          hintText: 'Kasun Perera',
                          border: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(12),
                          ),
                        ),
                      ),
                      const SizedBox(height: 12),
                      TextField(
                        controller: _phoneController,
                        keyboardType: TextInputType.phone,
                        decoration: InputDecoration(
                          labelText: 'Phone Number',
                          hintText: '0771234567',
                          border: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(12),
                          ),
                        ),
                      ),
                      const SizedBox(height: 12),
                    ],
                    TextField(
                      controller: _codeController,
                      textCapitalization: TextCapitalization.characters,
                      decoration: InputDecoration(
                        labelText: 'ETF Number *',
                        hintText: 'e.g. 268',
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(12),
                        ),
                      ),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: _pinController,
                      obscureText: true,
                      keyboardType: TextInputType.number,
                      maxLength: 6,
                      decoration: InputDecoration(
                        labelText: _isSignUp ? '4-Digit PIN *' : 'PIN (if set)',
                        counterText: '',
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(12),
                        ),
                      ),
                    ),
                    if (!_isSignUp)
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Checkbox(
                                value: _rememberMe,
                                onChanged: (v) =>
                                    setState(() => _rememberMe = v ?? true),
                              ),
                              const Text('Remember me',
                                  style: TextStyle(fontSize: 13)),
                            ],
                          ),
                          TextButton(
                            onPressed: _loading ? null : _requestForgotPin,
                            child: const Text('Forgot PIN?'),
                          ),
                        ],
                      ),
                    if (_success != null) ...[
                      const SizedBox(height: 12),
                      Text(
                        _success!,
                        style: const TextStyle(
                          color: Color(0xFF059669),
                          fontSize: 13,
                          fontWeight: FontWeight.w500,
                        ),
                      ),
                    ],
                    if (_error != null) ...[
                      const SizedBox(height: 12),
                      Text(
                        _error!,
                        style: const TextStyle(color: Colors.red, fontSize: 13),
                      ),
                    ],
                    const SizedBox(height: 16),
                    Row(
                      children: [
                        Expanded(
                          child: SizedBox(
                            height: 48,
                            child: FilledButton(
                              onPressed: _loading ? null : _submit,
                              style: FilledButton.styleFrom(
                                backgroundColor: const Color(0xFF0F172A),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(12),
                                ),
                              ),
                              child: _loading
                                  ? const SizedBox(
                                      width: 20,
                                      height: 20,
                                      child: CircularProgressIndicator(
                                        strokeWidth: 2,
                                        color: Colors.white,
                                      ),
                                    )
                                  : Text(_isSignUp ? 'Register Rep' : 'Sign In'),
                            ),
                          ),
                        ),
                        if (!_isSignUp && _canUseBiometrics) ...[
                          const SizedBox(width: 10),
                          SizedBox(
                            height: 48,
                            child: OutlinedButton(
                              onPressed: _loading ? null : _biometricLogin,
                              style: OutlinedButton.styleFrom(
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(12),
                                ),
                              ),
                              child: const Icon(Icons.fingerprint, size: 28),
                            ),
                          ),
                        ],
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
