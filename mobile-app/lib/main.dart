import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'config.dart';
import 'screens/home_screen.dart';
import 'screens/login_screen.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();

  await Supabase.initialize(
    url: AppConfig.supabaseUrl,
    anonKey: AppConfig.supabaseAnonKey,
  );

  final prefs = await SharedPreferences.getInstance();
  final repId = prefs.getString('rep_id');
  final repName = prefs.getString('rep_name');
  final repCode = prefs.getString('rep_code');

  runApp(
    FieldTrackApp(
      initialRepId: repId,
      initialRepName: repName,
      initialRepCode: repCode,
    ),
  );
}

class FieldTrackApp extends StatelessWidget {
  final String? initialRepId;
  final String? initialRepName;
  final String? initialRepCode;

  const FieldTrackApp({
    super.key,
    this.initialRepId,
    this.initialRepName,
    this.initialRepCode,
  });

  @override
  Widget build(BuildContext context) {
    final isLoggedIn =
        initialRepId != null && initialRepName != null && initialRepCode != null;

    return MaterialApp(
      title: 'FieldTrack Rep',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorSchemeSeed: const Color(0xFF059669),
        useMaterial3: true,
      ),
      home: isLoggedIn
          ? HomeScreen(
              repId: initialRepId!,
              repName: initialRepName!,
              repCode: initialRepCode!,
            )
          : const LoginScreen(),
    );
  }
}
