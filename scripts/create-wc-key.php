<?php
/**
 * Creates a WooCommerce REST API key for the Kaze storefront.
 *
 * WooCommerce stores only a hash of the consumer secret, so `wp wc` cannot
 * print it back. This script writes the credentials to a JSON file that the
 * shell wrapper reads, so the secret never has to be retyped by hand.
 *
 * Run through wp-cli:
 *   wp eval-file scripts/create-wc-key.php --path=...
 *
 * The output file (`.wc-key.json` in the project root) holds a live credential
 * and is gitignored. It is deliberately outside any committed directory so the
 * secret cannot be published by accident.
 *
 * @package Kaze\Scripts
 */

if ( ! class_exists( 'WooCommerce' ) ) {
	fwrite( STDERR, "WooCommerce is not active.\n" );
	exit( 1 );
}

global $wpdb;

$description = 'Kaze storefront (read write)';
$user_id     = 1;

// Reuse a key with the same description so repeated runs stay idempotent.
$existing = $wpdb->get_var(
	$wpdb->prepare(
		"SELECT key_id FROM {$wpdb->prefix}woocommerce_api_keys WHERE description = %s",
		$description
	)
);
if ( $existing ) {
	$wpdb->delete( "{$wpdb->prefix}woocommerce_api_keys", array( 'key_id' => (int) $existing ) );
}

$consumer_key    = 'ck_' . wc_rand_hash();
$consumer_secret = 'cs_' . wc_rand_hash();

$inserted = $wpdb->insert(
	"{$wpdb->prefix}woocommerce_api_keys",
	array(
		'user_id'         => $user_id,
		'description'     => $description,
		'permissions'     => 'read_write',
		'consumer_key'    => wc_api_hash( $consumer_key ),
		'consumer_secret' => $consumer_secret,
		'truncated_key'   => substr( $consumer_key, -7 ),
	),
	array( '%d', '%s', '%s', '%s', '%s', '%s' )
);

if ( ! $inserted ) {
	fwrite( STDERR, "Could not insert the API key: {$wpdb->last_error}\n" );
	exit( 1 );
}

$payload = array(
	'consumer_key'    => $consumer_key,
	'consumer_secret' => $consumer_secret,
	'key_id'          => (int) $wpdb->insert_id,
	'permissions'     => 'read_write',
);

$target = dirname( __DIR__ ) . DIRECTORY_SEPARATOR . '.wc-key.json';
if ( false === file_put_contents( $target, wp_json_encode( $payload, JSON_PRETTY_PRINT ) ) ) {
	fwrite( STDERR, "Could not write {$target}\n" );
	exit( 1 );
}

WP_CLI::success( "WooCommerce key #{$payload['key_id']} created and written to .wc-key.json" );
