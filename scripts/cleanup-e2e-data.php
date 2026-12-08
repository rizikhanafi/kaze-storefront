<?php
/**
 * Removes the customers, orders and reviews created by the e2e suite.
 *
 * The suite creates accounts named `e2e<timestamp>` and `co<timestamp>`, so the
 * script finds them by prefix instead of a hardcoded list. Real accounts are
 * never touched: anything not matching those prefixes is skipped.
 *
 * Run with:
 *   .\scripts\wp.ps1 eval-file scripts\cleanup-e2e-data.php
 */

/** Accounts the test suite creates, by local-part prefix. */
$prefixes = array( 'e2e', 'co' );
$pattern  = '/^(?:' . implode( '|', array_map( 'preg_quote', $prefixes ) ) . ')\d+$/';

$targets = array();
foreach ( get_users( array( 'role' => 'customer' ) ) as $user ) {
	$local = strstr( $user->user_email, '@', true );
	if ( false !== $local && preg_match( $pattern, $local ) ) {
		$targets[] = $user;
	}
}

if ( empty( $targets ) ) {
	echo "no test accounts found\n";
	return;
}

foreach ( $targets as $user ) {
	$id = (int) $user->ID;

	$comments = get_comments( array( 'user_id' => $id, 'type' => 'review', 'status' => 'any' ) );
	foreach ( $comments as $comment ) {
		wp_delete_comment( $comment->comment_ID, true );
		printf( "deleted review %d\n", $comment->comment_ID );
	}

	$orders = wc_get_orders( array( 'customer_id' => $id, 'limit' => -1 ) );
	foreach ( $orders as $order ) {
		printf( "deleted order #%d (%s)\n", $order->get_id(), $order->get_status() );
		$order->delete( true );
	}

	require_once ABSPATH . 'wp-admin/includes/user.php';
	wp_delete_user( $id );
	printf( "deleted user %d %s\n", $id, $user->user_email );
}

// Drop any guest orders the suite may have left behind.
foreach ( wc_get_orders( array( 'limit' => -1, 'customer_id' => 0 ) ) as $order ) {
	$email = strtolower( (string) $order->get_billing_email() );
	$local = strstr( $email, '@', true );
	if ( false !== $local && preg_match( $pattern, $local ) ) {
		printf( "deleted guest order #%d (%s)\n", $order->get_id(), $order->get_status() );
		$order->delete( true );
	}
}

echo "done\n";
